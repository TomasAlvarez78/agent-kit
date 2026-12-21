// The state machine. Deterministic: no model decides whether a change moves on.
// Record: <project>/<stateDir>/governance/<id>.json   ·   Flow: the pack's workflow.json, or <stateDir>/workflow.json
//
//   govern.mjs start    (--ticket ABC-12 | --change <name> | --title "...") --lane <lane> [--change-id <name>] [--by <name>]
//   govern.mjs status   [--ticket T | --change C] [--json]
//   govern.mjs next     [--ticket T | --change C]          who runs, with what inputs, and what evidence to leave
// Common options: --project <repo> (default cwd) · --json
// Exit: 0 OK · 1 refused by the flow (missing evidence, gate, ...) · 2 usage error
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allPhases, resolve, slug, WorkflowError } from '../lib/workflow.mjs';
import { loadContext } from './context.mjs';
import { runDir } from './evidence.mjs';
import { differsFromBase, gitIn, isOwnFile, matchesAny } from './stamp.mjs';

const BOOL_FLAGS = ['--json', '--allow-downgrade'];
const TICKET = /^[A-Za-z][A-Za-z0-9]*-\d+$/;
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function run(argv, { workflow }) {
  const cmd = argv[0];
  const pos = [];
  for (let i = 1; i < argv.length; i++) {
    if (argv[i].startsWith('--')) { if (!BOOL_FLAGS.includes(argv[i])) i++; continue; }
    pos.push(argv[i]);
  }
  const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const flag = (n) => argv.includes(n);
  const JSON_OUT = flag('--json');

  let ctx;
  try {
    ctx = await loadContext({ workflow, project: opt('--project') || process.cwd() });
  } catch (e) {
    if (!(e instanceof WorkflowError)) throw e;
    console.error(e.message);
    process.exit(2);
  }
  const { wf, t, project: PROJECT } = ctx;
  // Packs with a ticket keep the key `ticket` in records and output; the others use `id`
  const ID = wf.ticket ? 'ticket' : 'id';

  const human = (o) => {
    if (o.refused) return `${t('refused', { reason: o.refused })}${o.missing ? '\n  - ' + o.missing.join('\n  - ') : ''}`;
    return Object.entries(o).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n');
  };
  function out(obj, code = 0) {
    if (JSON_OUT) console.log(JSON.stringify(obj, null, 2));
    else if (typeof obj === 'string') console.log(obj);
    else console.log(human(obj));
    process.exit(code);
  }
  const refuse = (reason, extra = {}) => out({ ok: false, refused: reason, ...extra }, 1);
  const usage = (msg) => { console.error(msg); process.exit(2); };

  // ---------- git
  const git = gitIn(PROJECT);
  const branch = () => git('rev-parse', '--abbrev-ref', 'HEAD');
  function changedFiles() {
    const mb = git('merge-base', 'HEAD', wf.baseBranch) || git('rev-parse', 'HEAD');
    const tracked = (mb ? git('diff', '--name-only', mb) : '') || '';
    const untracked = git('ls-files', '--others', '--exclude-standard') || '';
    return [...new Set([...tracked.split('\n'), ...untracked.split('\n')])]
      .filter((f) => f && !isOwnFile(ctx, f) && !matchesAny(wf.ignore, f));
  }

  // ---------- record
  const govDir = join(ctx.stateDir, 'governance');
  const recPath = (id) => join(govDir, `${id}.json`);
  const idOf = (r) => r[ID] ?? r.ticket ?? r.id;
  // Records written before phase ids were strings have numbers: read them as the ids they are
  function normalize(r) {
    const s = (v) => (v == null ? v : String(v));
    r.phase = s(r.phase);
    for (const g of r.gates || []) { g.phase = s(g.phase); if (g.returnTo != null) g.returnTo = s(g.returnTo); }
    for (const h of r.history || []) for (const k of ['phase', 'to', 'from']) if (typeof h[k] === 'number') h[k] = s(h[k]);
    return r;
  }
  const readRecord = (f) => normalize(JSON.parse(readFileSync(f, 'utf8')));
  function recordId() {
    const given = opt(wf.ticket ? '--ticket' : '--change');
    if (given) return wf.ticket ? given.toUpperCase() : given;
    if (wf.ticket) {
      const m = (branch() || '').match(/^([A-Za-z][A-Za-z0-9]*-\d+)\//);
      if (m) return m[1].toUpperCase();
    }
    const open = existsSync(govDir)
      ? readdirSync(govDir).filter((f) => f.endsWith('.json')).map((f) => readRecord(join(govDir, f))).filter((r) => r.status !== 'closed')
      : [];
    if (open.length === 1) return idOf(open[0]);
    usage(t(wf.ticket ? 'id.unknownTicket' : 'id.unknownChange'));
  }
  const startArgs = (id) => (wf.ticket ? `--ticket ${id}` : `--change ${id}`);
  function load(id) {
    if (!existsSync(recPath(id))) refuse(t('record.missing', { id, startArgs: startArgs(id) }));
    return readRecord(recPath(id));
  }
  const now = () => new Date().toISOString();
  const log = (r, event, data = {}) => r.history.push({ at: now(), event, ...data });
  function save(r) {
    const b = branch();
    if (b && b !== r.branch && !wf.protectedBranches.includes(b)) { log(r, 'branch-changed', { from: r.branch, to: b }); r.branch = b; }
    mkdirSync(govDir, { recursive: true });
    r.updatedAt = now();
    writeFileSync(recPath(idOf(r)), JSON.stringify(r, null, 2) + '\n');
  }

  // ---------- the flow of a record's lane
  const flows = new Map();
  const flowOf = (r) => { if (!flows.has(r.lane)) flows.set(r.lane, resolve(wf, r.lane)); return flows.get(r.lane); };
  /** The phases a change goes through, in order: a per-task group stands for its own phases. */
  const lanePhases = (r) => flowOf(r).phases.flatMap((p) => (p.type === 'per-task' ? p.phases.map((q) => q.id) : [p.id]));
  // A phase as the lane resolved it ({auditor} filled in); a phase outside the lane as the file has it
  const phaseDef = (r, p) => allPhases(flowOf(r).phases).find((x) => x.id === p) ?? allPhases(wf.phases).find((x) => x.id === p);
  const groupOf = (r, p) => flowOf(r).phases.find((g) => g.type === 'per-task' && g.phases.some((q) => q.id === p)) ?? null;

  function enterPhase(r, p) {
    r.phase = p; r.status = 'in-progress';
    const prev = r.metrics.phases[p] || {};
    r.metrics.phases[p] = {
      ...prev,
      enteredAt: now(),
      completedAt: null,
      iterationsAtEntry: iterationsCount(r),
      visits: (prev.visits || 0) + 1,
      totalSeconds: prev.totalSeconds ?? (prev.minutes != null ? prev.minutes * 60 : 0),
      totalIterations: prev.totalIterations ?? (prev.iterations || 0),
    };
    log(r, 'phase-entered', { phase: p });
  }
  function finishPhase(r, p) {
    const m = r.metrics.phases[p] || {};
    m.completedAt = now();
    const deltaSec = m.enteredAt ? Math.max(0, Math.round((Date.parse(m.completedAt) - Date.parse(m.enteredAt)) / 1000)) : 0;
    const deltaIter = Math.max(0, iterationsCount(r) - (m.iterationsAtEntry || 0));
    m.totalSeconds = (m.totalSeconds || 0) + deltaSec;
    m.totalIterations = (m.totalIterations || 0) + deltaIter;
    m.minutes = Math.round(m.totalSeconds / 60);
    m.iterations = m.totalIterations;
    r.metrics.phases[p] = m;
    const list = lanePhases(r);
    const idx = list.indexOf(p);
    if (idx === list.length - 1) { r.phase = null; r.status = flowOf(r).close ? 'closing' : 'ready-to-close'; log(r, 'lane-completed'); }
    else enterPhase(r, list[idx + 1]);
  }
  // A build tool may count its runs in iterations.json next to the evidence
  function iterationsCount(r) {
    try { return JSON.parse(readFileSync(join(runDir(ctx, r.changeId), 'iterations.json'), 'utf8')).runs.length; } catch { return 0; }
  }

  // ---------- evidence
  const evidenceDir = (r, p) => runDir(ctx, r.changeId, p != null && groupOf(r, p) ? r.task : undefined);
  function readEvidence(r, agent, p) {
    const f = join(evidenceDir(r, p), `${agent}.json`);
    if (!existsSync(f)) return { agent, missing: true };
    try { return { agent, ...JSON.parse(readFileSync(f, 'utf8')) }; } catch { return { agent, invalid: true }; }
  }
  function requiredEvidence(r, p) {
    const d = phaseDef(r, p);
    const list = [...(d.evidence || [])];
    if (d.type === 'check') list.push(d.id);
    const { changed: ifChanged = {}, profile: ifProfile = {} } = d.evidenceIf || {};
    if (Object.keys(ifChanged).length) {
      const changed = changedFiles();
      // a change of only the project's version doesn't count
      for (const [agent, files] of Object.entries(ifChanged)) {
        if (files.map((f) => ctx.expand(f, { changeId: r.changeId })).some((f) => changed.includes(f) && differsFromBase(ctx, f))) list.push(agent);
      }
    }
    for (const [agent, required] of Object.entries(ifProfile)) if (required === true) list.push(agent);
    return [...new Set(list)];
  }
  const relRunDir = (r, p) => [wf.stateDir, 'runs', r.changeId, ...(p != null && groupOf(r, p) ? [`task-${r.task}`] : [])].join('/');

  /** Phase ids with a per-task group standing for its own phases. */
  const expandGroups = (r, ids) => ids.flatMap((id) => flowOf(r).phases.find((g) => g.id === id && g.type === 'per-task')?.phases.map((q) => q.id) ?? [id]);

  function gateSummary(r, p) {
    const lines = [];
    for (const sp of expandGroups(r, phaseDef(r, p).summaryOf || [])) {
      if (!lanePhases(r).includes(sp)) continue;
      for (const agent of requiredEvidence(r, sp)) {
        const e = readEvidence(r, agent, sp);
        lines.push(e.missing ? t('summary.noEvidence', { agent }) : t('summary.line', { agent, status: e.status, summary: e.summary || '' }));
      }
    }
    return lines;
  }

  // ---------- commands
  switch (cmd) {
    case 'start': {
      const lane = opt('--lane');
      let id, changeId;
      if (wf.ticket) {
        const ticket = opt('--ticket');
        if (!ticket || !lane) usage(t('start.usageTicket'));
        if (!TICKET.test(ticket)) usage(t('start.badTicket'));
        id = ticket.toUpperCase();
      } else {
        const change = opt('--change');
        if ((!change && !opt('--title')) || !lane) usage(t('start.usageChange'));
        if (change && !KEBAB.test(change)) usage(t('start.badChange', { change }));
        id = change || slug(opt('--title'));
        if (!id) usage(t('start.usageChange'));
      }
      if (!Object.hasOwn(wf.lanes, lane)) usage(t('start.badLane', { lane, lanes: wf.laneOrder.join(', ') }));
      if (existsSync(recPath(id))) refuse(t('start.exists', { id }));
      const b = branch();
      const warnings = [];
      const expected = t(wf.ticket ? 'start.ticketBranch' : 'start.typeBranch', { id });
      if (b && wf.protectedBranches.includes(b)) warnings.push(t('start.protected', { branch: b, expected }));
      else if (wf.ticket && b && !b.toUpperCase().startsWith(id + '/')) warnings.push(t('start.otherBranch', { branch: b, expected }));
      if (wf.ticket) {
        const suffix = b && b.includes('/') ? b.split('/').slice(1).join('-') : 'change';
        changeId = opt('--change-id') || `${id.toLowerCase()}-${suffix.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}`;
      } else changeId = id;
      const r = { [ID]: id, lane, changeId, branch: b, baseBranch: wf.baseBranch, status: 'in-progress', phase: null, createdAt: now(),
        createdBy: opt('--by') || null, policyVersion: wf.version, gates: [], exceptions: [], metrics: { phases: {} }, history: [] };
      log(r, 'started', { lane, by: opt('--by') || null });
      enterPhase(r, lanePhases(r)[0]);
      save(r);
      out({ ok: true, [ID]: id, lane, changeId, phase: r.phase, warnings, record: recPath(id) });
    }
    case 'status': {
      const r = load(recordId());
      const p = r.phase;
      out({ [ID]: idOf(r), lane: r.lane, status: r.status, phase: p, phaseName: p ? phaseDef(r, p).name : null, lanePhases: lanePhases(r),
        changeId: r.changeId, branch: r.branch,
        gates: r.gates.map((g) => t('gate.line', { phase: g.phase, decision: g.decision, by: g.by, at: g.at.slice(0, 16) })),
        exceptions: r.exceptions.length,
        metrics: Object.fromEntries(Object.entries(r.metrics.phases).map(([k, v]) => [k, { minutes: v.minutes ?? null, iterations: v.iterations ?? null }])) });
    }
    case 'next': {
      const r = load(recordId());
      const id = idOf(r);
      const flow = flowOf(r);
      if (r.status === 'closed') out({ [ID]: id, status: 'closed', action: t('next.closed') });
      if (r.status === 'ready-to-close') out({ [ID]: id, action: 'govern.mjs close', note: t('next.noClose', { lane: r.lane }) });
      if (r.status === 'closing') out({ [ID]: id, action: t('next.closeAction'), agent: flow.close.agent, mode: flow.close.mode ?? null,
        inputs: { changeId: r.changeId }, evidence: flow.close.evidence ?? [], then: 'govern.mjs close' });
      const p = r.phase;
      const d = phaseDef(r, p);
      { // recorded once per entry into the phase: the board shows it
        const ev = d.type === 'gate' ? 'gate-presented' : 'phase-delegated';
        const entered = r.metrics.phases[p]?.enteredAt || '';
        if (!r.history.some((h) => h.event === ev && h.phase === p && h.at >= entered)) { log(r, ev, { phase: p, agent: d.agent || null }); save(r); }
      }
      if (d.type === 'gate') out({ [ID]: id, phase: p, name: d.name, type: t('type.gate'), freezesCode: !!d.freezesCode,
        signoffs: wf.lanes[r.lane].signoffs?.[p] ?? [], summary: gateSummary(r, p), action: t('next.gateAction', { phase: p }) });
      if (d.type === 'check') out({ [ID]: id, lane: r.lane, phase: p, name: d.name, type: t('type.check'),
        commands: d.command ? [d.command] : wf.checks, action: t('next.checkAction', { phase: p }) });
      out({ [ID]: id, lane: r.lane, phase: p, name: d.name, type: t('type.agent'), agent: d.agent, mode: d.mode || null, steps: d.steps || null,
        inputs: { [ID]: id, changeId: r.changeId, lane: r.lane, ...wf.lanes[r.lane].inputs, baseBranch: r.baseBranch, protectedBranches: wf.protectedBranches },
        preCheck: d.preCheck ? `evidence.mjs verify --project . --change ${r.changeId}` : null,
        requiredEvidence: requiredEvidence(r, p).map((a) => `${relRunDir(r, p)}/${a}.json`),
        then: `govern.mjs complete ${p}` });
    }
    default:
      usage(t('usage'));
  }
}
