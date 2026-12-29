import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadContext } from '../../engine/context.mjs';
import { boardState, view } from '../../engine/board.mjs';
import { makeRepo, packFlow } from './helpers.mjs';

const workflow = fileURLToPath(new URL('../fixtures/demo-pack/workflow.json', import.meta.url));
const ok = (r) => { assert.equal(r.status, 0, `exit ${r.status}: ${r.stdout}${r.stderr}`); return r; };

/** Every file under a folder with a hash of its bytes. */
function tree(dir, base = dir, out = {}) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) tree(p, base, out);
    else out[p.slice(base.length)] = createHash('sha256').update(readFileSync(p)).digest('hex');
  }
  return out;
}
function started(t, options) {
  const repo = makeRepo(t, options);
  ok(repo.gov('start', '--ticket', 'DEMO-1', '--lane', 'full', '--by', 'alice'));
  ok(repo.gov('next'));
  return repo;
}
const snapshot = (repo) => {
  // outside .demo/, inside the repo that the test removes
  const file = join(repo.dir, 'board.html');
  ok(repo.node('board.mjs', ['--html', file]));
  return readFileSync(file, 'utf8');
};

test('snapshot leaves the state untouched', (t) => {
  const repo = started(t);
  const before = tree(join(repo.dir, '.demo'));
  const html = snapshot(repo);
  assert.deepEqual(tree(join(repo.dir, '.demo')), before);
  assert.match(html, /DEMO-1/);
});

test('terminal once', (t) => {
  const repo = started(t);
  const r = ok(repo.node('board.mjs', ['--terminal', '--once']));
  assert.match(r.stdout, /DEMO-1/);
  assert.match(r.stdout, /propose · Propose/);
  assert.match(r.stdout, /Governance · kit-repo-/);
});

test('terminal: local time', (t) => {
  const repo = started(t);
  const r = repo.record('DEMO-1');
  r.history.at(-1).at = '2026-01-05T10:00:00.000Z';
  repo.write('.demo/governance/DEMO-1.json', JSON.stringify(r, null, 2));
  const zone = process.env.TZ;
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
  process.env.TZ = 'Asia/Kolkata';
  // 15:30, written as this machine's locale does
  const local = new Date('2026-01-05T10:00:00Z').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  const { stdout } = ok(repo.node('board.mjs', ['--terminal', '--once']));
  assert.match(local, /30/);
  assert.ok(stdout.includes(`  ${local}  `), stdout);
  assert.doesNotMatch(stdout, /^ {2}10:00 {2}/m);
});

test('a made-up flow', async (t) => {
  const flow = packFlow();
  flow.phases[0].name = 'Dream it up';
  flow.phases[0].agent = 'dreamer';
  flow.evidenceScopes.agents.dreamer = flow.evidenceScopes.agents.planner;
  flow.auditor = 'agy';
  flow.phases.find((p) => p.id === 'review').agent = '{auditor}';
  flow.close.agent = 'archivist';
  flow.close.mode = 'shelve';
  const repo = started(t, { flow });
  const ctx = await loadContext({ workflow, project: repo.dir });
  const S = boardState(ctx);
  const r = S.tickets[0];
  const v = view(r, S, Date.now());
  assert.deepEqual([v.steps[0].name, v.steps[0].owner, v.now.who], ['Dream it up', 'dreamer', 'dreamer']);
  assert.equal(S.phases.review.owner, 'agy');
  assert.match(ok(repo.node('board.mjs', ['--terminal', '--once'])).stdout, /propose · Dream it up  ·  dreamer/);
  assert.match(snapshot(repo), /Dream it up/);
  // a closing record shows the flow's close agent and mode
  const file = join(repo.dir, '.demo', 'governance', 'DEMO-1.json');
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), status: 'closing', phase: null }));
  const out = ok(repo.node('board.mjs', ['--terminal', '--once'])).stdout;
  assert.match(out, /Closing  ·  archivist/);
  assert.match(out, /archivist in shelve mode, to close the change\./);
});

test('old records with numbers', async (t) => {
  const repo = started(t);
  const file = join(repo.dir, '.demo', 'governance', 'DEMO-1.json');
  const r = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...r, phase: 1, history: [...r.history, { at: r.createdAt, event: 'phase-entered', phase: 1 }] }));
  const ctx = await loadContext({ workflow, project: repo.dir });
  const rec = boardState(ctx).tickets[0];
  assert.equal(rec.phase, '1');
  assert.equal(rec.history.at(-1).phase, '1');
});

test('limit from the profile', async (t) => {
  const repo = started(t, { profile: { git: { baseBranch: 'develop' }, build: { maxMinutes: 45 } } });
  const ctx = await loadContext({ workflow, project: repo.dir });
  const S = boardState(ctx, { slow: 20 });
  const r = S.tickets[0];
  const at = (phase) => view({ ...r, phase, metrics: { phases: { [phase]: { enteredAt: r.createdAt } } } }, S, Date.now()).now.limitMin;
  assert.equal(at('build'), 45);
  assert.equal(at('code'), 20);
});

test('English board', (t) => {
  const repo = started(t);
  repo.write('openspec/changes/demo-1-new-thing/proposal.md', '# P\n');
  repo.writeEv('demo-1-new-thing', 'planner');
  ok(repo.gov('complete', 'propose'));
  ok(repo.gov('approve', 'approve-plan', '--by', 'alice'));
  const en = snapshot(repo);
  assert.match(en, /Approvals/);
  assert.doesNotMatch(en, /Aprobaciones/);
  assert.match(en, /<html lang="en">/);

  const flow = packFlow();
  flow.language = 'es';
  const es = snapshot(started(t, { flow }));
  assert.match(es, /Aprobaciones/);
  assert.match(es, /<html lang="es">/);
});
