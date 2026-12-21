import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeRepo, packFlow } from './helpers.mjs';

const json = (r) => { try { return JSON.parse(r.stdout); } catch { assert.fail(`not JSON (exit ${r.status}): ${r.stdout}${r.stderr}`); } };
const ok = (r) => { assert.equal(r.status, 0, `exit ${r.status}: ${r.stdout}${r.stderr}`); return json(r); };

/** The made-up flow without a ticket, with a lane that has no proposal. */
function withoutTicket() {
  const flow = packFlow();
  flow.ticket = false;
  flow.lanes.fix = { phases: ['code', 'build', 'review'] };
  flow.laneOrder = ['look', 'fix', 'small', 'full', 'major'];
  return flow;
}

test('start: with a ticket', (t) => {
  const { dir, gov, record } = makeRepo(t);
  const out = ok(gov('start', '--ticket', 'DEMO-1', '--lane', 'full', '--by', 'alice'));
  assert.equal(out.ticket, 'DEMO-1');
  assert.equal(out.changeId, 'demo-1-new-thing');
  assert.equal(out.phase, 'propose');
  assert.deepEqual(out.warnings, []);
  assert.ok(existsSync(join(dir, '.demo/governance/DEMO-1.json')));
  const r = record('DEMO-1');
  assert.equal(r.baseBranch, 'develop');
  assert.equal(r.createdBy, 'alice');
  assert.equal(r.metrics.phases.propose.visits, 1);
  assert.equal(ok(gov('status', '--ticket', 'demo-1')).ticket, 'DEMO-1');
  assert.equal(ok(gov('start', '--ticket', 'DEMO-2', '--lane', 'full', '--change-id', 'demo-2-other')).changeId, 'demo-2-other');
});

test('start: without a ticket', (t) => {
  const { gov, record } = makeRepo(t, { flow: withoutTicket(), branch: 'feat/add-thing' });
  const first = ok(gov('start', '--change', 'add-thing', '--lane', 'full'));
  assert.equal(first.id, 'add-thing');
  assert.equal(first.ticket, undefined);
  const second = ok(gov('start', '--title', 'Fix: the timeout', '--lane', 'fix'));
  assert.deepEqual([second.id, second.changeId, second.phase], ['fix-the-timeout', 'fix-the-timeout', 'code']);
  assert.equal(record('add-thing').changeId, 'add-thing');
  assert.equal(ok(gov('status', '--change', 'fix-the-timeout')).id, 'fix-the-timeout');
});

test('start: refusals and warnings', (t) => {
  const { gov } = makeRepo(t, { branch: null });
  assert.equal(gov('start', '--ticket', '12', '--lane', 'full').status, 2);
  const lane = gov('start', '--ticket', 'DEMO-1', '--lane', 'huge');
  assert.equal(lane.status, 2);
  assert.match(lane.stderr, /invalid lane: huge \(look, small, full, major\)/);
  const started = ok(gov('start', '--ticket', 'DEMO-1', '--lane', 'full'));
  assert.equal(started.warnings.length, 1);
  assert.match(started.warnings[0], /protected branch develop/);
  const again = gov('start', '--ticket', 'DEMO-1', '--lane', 'full');
  assert.equal(again.status, 1);
  assert.match(json(again).refused, /already a record for DEMO-1/);
});

test('status: after start', (t) => {
  const { gov } = makeRepo(t);
  ok(gov('start', '--ticket', 'DEMO-1', '--lane', 'small'));
  const s = ok(gov('status'));
  assert.equal(s.ticket, 'DEMO-1');
  assert.equal(s.phaseName, 'Propose');
  assert.deepEqual(s.lanePhases, ['propose', 'code', 'build', 'review', 'approve-merge', 'release', 'accept']);
  assert.deepEqual(s.gates, []);
  assert.deepEqual(s.metrics, { propose: { minutes: null, iterations: null } });
  assert.equal(gov('status', '--ticket', 'DEMO-9').status, 1);
});

test('next: agent phase', (t) => {
  const { gov } = makeRepo(t);
  ok(gov('start', '--ticket', 'DEMO-1', '--lane', 'full'));
  const n = ok(gov('next'));
  assert.equal(n.type, 'agent');
  assert.equal(n.agent, 'planner');
  assert.equal(n.mode, 'proposal');
  assert.deepEqual(n.inputs, { ticket: 'DEMO-1', changeId: 'demo-1-new-thing', lane: 'full', bump: 'minor', baseBranch: 'develop',
    protectedBranches: ['main', 'master', 'develop'] });
  assert.deepEqual(n.requiredEvidence, ['.demo/runs/demo-1-new-thing/planner.json']);
  assert.equal(n.then, 'govern.mjs complete propose');
});

test('next: gate', (t) => {
  const flow = packFlow();
  // a lane that starts at a gate, which then has nothing to return to
  flow.lanes.decide = { phases: ['approve-plan', 'code'], signoffs: { 'approve-plan': ['consumers'] } };
  delete flow.returns['approve-plan'];
  flow.laneOrder = ['look', 'decide', 'small', 'full', 'major'];
  const { gov } = makeRepo(t, { flow });
  ok(gov('start', '--ticket', 'DEMO-1', '--lane', 'decide'));
  const n = ok(gov('next'));
  assert.equal(n.type, 'human-gate');
  assert.deepEqual(n.signoffs, ['consumers']);
  assert.deepEqual(n.summary, []);
  assert.match(n.action, /approve approve-plan --by <name>/);
});

test('next: recorded once', (t) => {
  const { gov, record } = makeRepo(t);
  ok(gov('start', '--ticket', 'DEMO-1', '--lane', 'full'));
  ok(gov('next'));
  ok(gov('next'));
  assert.equal(record('DEMO-1').history.filter((h) => h.event === 'phase-delegated').length, 1);
});

test('old records with numbers for phases', (t) => {
  const flow = packFlow();
  flow.phases = flow.phases.map((p, i) => ({ ...p, id: String(i + 1) }));
  const rename = (id) => String(packFlow().phases.findIndex((p) => p.id === id) + 1);
  for (const p of flow.phases) {
    if (p.summaryOf) p.summaryOf = p.summaryOf.map(rename);
    if (p.checkFrozenSince) p.checkFrozenSince = rename(p.checkFrozenSince);
  }
  flow.returns = Object.fromEntries(Object.entries(flow.returns).map(([a, b]) => [rename(a), rename(b)]));
  flow.lanes = { look: { phases: ['1', '5'] }, small: {}, full: {}, major: {} };
  const { gov, write, record } = makeRepo(t, { flow });
  ok(gov('start', '--ticket', 'DEMO-1', '--lane', 'full'));
  const r = record('DEMO-1');
  r.phase = 1;
  r.history = r.history.map((h) => (h.phase ? { ...h, phase: 1 } : h));
  write('.demo/governance/DEMO-1.json', JSON.stringify(r));
  const s = ok(gov('status'));
  assert.equal(s.phase, '1');
  assert.equal(s.phaseName, 'Propose');
});

// ---------- complete, gates, returns, lanes and exceptions

/** Starts DEMO-1 in a lane of the made-up pack and brings it to `phase`, writing each phase's evidence. */
function walk(repo, lane, phase) {
  const { gov, write, writeEv, record } = repo;
  ok(gov('start', '--ticket', 'DEMO-1', '--lane', lane));
  const change = 'demo-1-new-thing';
  const evidenceOf = { propose: ['planner'], code: ['writer', 'tester'], build: ['builder'], review: ['reviewer'], release: ['releaser'] };
  for (;;) {
    const p = record('DEMO-1').phase;
    if (p === phase) return change;
    if (p === 'propose') write(`openspec/changes/${change}/proposal.md`, '# Proposal\n');
    if (evidenceOf[p]) { for (const a of evidenceOf[p]) writeEv(change, a); ok(gov('complete', p)); }
    else ok(gov('approve', p, '--by', 'alice'));
  }
}
const refusal = (r) => { assert.equal(r.status, 1, `expected a refusal: ${r.stdout}${r.stderr}`); return json(r); };

test('complete: missing evidence', (t) => {
  const repo = makeRepo(t);
  repo.gov('start', '--ticket', 'DEMO-1', '--lane', 'full');
  repo.write('openspec/changes/demo-1-new-thing/proposal.md', '# P\n');
  const out = refusal(repo.gov('complete', 'propose'));
  assert.deepEqual(out.missing, ['missing evidence planner.json in .demo/runs/demo-1-new-thing/']);
  assert.equal(repo.record('DEMO-1').history.filter((h) => h.event === 'complete-refused').length, 1);
  assert.match(refusal(repo.gov('complete', 'code')).refused, /current phase is propose, not code/);
});

test('complete: stale evidence', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'code');
  repo.writeEv('demo-1-new-thing', 'writer');
  repo.writeEv('demo-1-new-thing', 'tester');
  repo.write('src/app.js', 'export const app = 2;\n');
  const out = refusal(repo.gov('complete', 'code'));
  assert.ok(out.missing.some((m) => m.startsWith('writer: evidence is out of date') && m.includes('src/app.js')), out.missing.join('\n'));
});

test('complete: files except a lane', (t) => {
  const repo = makeRepo(t);
  ok(repo.gov('start', '--ticket', 'DEMO-1', '--lane', 'look'));
  repo.writeEv('demo-1-new-thing', 'planner');
  assert.equal(ok(repo.gov('complete', 'propose')).nextPhase, 'review');
  const other = makeRepo(t);
  ok(other.gov('start', '--ticket', 'DEMO-1', '--lane', 'full'));
  other.writeEv('demo-1-new-thing', 'planner');
  assert.deepEqual(refusal(other.gov('complete', 'propose')).missing, ['missing openspec/changes/demo-1-new-thing/proposal.md']);
});

test('complete: pre-check', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'review');
  repo.write('src/app.js', 'export const app = 2;\n');
  repo.writeEv('demo-1-new-thing', 'reviewer');
  const out = refusal(repo.gov('complete', 'review'));
  assert.ok(out.missing.some((m) => m.startsWith('writer: evidence is out of date')), out.missing.join('\n'));
});

/** The made-up flow with a check phase before the code. */
function withCheck(command) {
  const flow = packFlow();
  flow.phases.splice(2, 0, { id: 'lint', name: 'Lint', type: 'check', command });
  flow.lanes.checked = { phases: ['lint', 'code'] };
  flow.laneOrder = ['look', 'checked', 'small', 'full', 'major'];
  return flow;
}

test('check: failing', (t) => {
  const repo = makeRepo(t, { flow: withCheck('node -e "console.log(\'lint says no\'); process.exit(3)"') });
  ok(repo.gov('start', '--ticket', 'DEMO-1', '--lane', 'checked'));
  assert.equal(ok(repo.gov('next')).type, 'check');
  const out = refusal(repo.gov('complete', 'lint'));
  assert.ok(out.missing.some((m) => m.includes('ended with code 3')), out.missing.join('\n'));
  const ev = JSON.parse(readFileSync(join(repo.dir, '.demo/runs/demo-1-new-thing/lint.json'), 'utf8'));
  assert.equal(ev.status, 'fail');
  assert.equal(ev.commands[0].exitCode, 3);
  assert.match(ev.output, /lint says no/);
  assert.equal(repo.record('DEMO-1').history.at(-1).event, 'complete-refused');
});

test('check: passing', (t) => {
  const repo = makeRepo(t, { flow: withCheck('node -e "process.exit(0)"') });
  ok(repo.gov('start', '--ticket', 'DEMO-1', '--lane', 'checked'));
  assert.equal(ok(repo.gov('complete', 'lint')).nextPhase, 'code');
  assert.equal(JSON.parse(readFileSync(join(repo.dir, '.demo/runs/demo-1-new-thing/lint.json'), 'utf8')).status, 'pass');
});

const blocker = { status: 'fail', findings: [{ id: 'SEC-1', severity: 'blocker', description: 'a hole' }] };

test('except: covers a blocker', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'code');
  repo.writeEv('demo-1-new-thing', 'writer', blocker);
  repo.writeEv('demo-1-new-thing', 'tester');
  assert.match(refusal(repo.gov('complete', 'code')).missing.join('\n'), /writer: status fail \(blockers without an exception: SEC-1\)/);
  ok(repo.gov('except', '--rule', 'SEC-1', '--reason', 'fixed next sprint', '--by', 'alice', '--until', '2999-01-01'));
  assert.equal(ok(repo.gov('complete', 'code')).nextPhase, 'build');
});

test('except: expired or given by an agent', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'code');
  repo.writeEv('demo-1-new-thing', 'writer', blocker);
  repo.writeEv('demo-1-new-thing', 'tester');
  ok(repo.gov('except', '--rule', 'SEC-1', '--reason', 'old', '--by', 'alice', '--until', '2000-01-01'));
  refusal(repo.gov('complete', 'code'));
  assert.match(refusal(repo.gov('except', '--rule', 'SEC-1', '--reason', 'mine', '--by', 'writer')).refused, /a person decides: writer/);
});

test('evidence if: changed file', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'code');
  repo.write('package.json', '{\n  "name": "demo-app",\n  "version": "1.0.0",\n  "dependencies": { "x": "1" }\n}\n');
  assert.ok(ok(repo.gov('next')).requiredEvidence.includes('.demo/runs/demo-1-new-thing/dep-check.json'));
});

test('evidence if: version-only change', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'code');
  repo.write('package.json', '{\n  "name": "demo-app",\n  "version": "1.1.0"\n}\n');
  assert.deepEqual(ok(repo.gov('next')).requiredEvidence.map((f) => f.split('/').at(-1)), ['writer.json', 'tester.json']);
});

test('evidence if: profile switch', (t) => {
  const required = makeRepo(t);
  walk(required, 'full', 'code');
  assert.ok(ok(required.gov('next')).requiredEvidence.some((f) => f.endsWith('/tester.json')));
  const skipped = makeRepo(t, { profile: { git: { baseBranch: 'develop' }, tests: { required: false } } });
  walk(skipped, 'full', 'code');
  assert.deepEqual(ok(skipped.gov('next')).requiredEvidence.map((f) => f.split('/').at(-1)), ['writer.json']);
});

test('gates: stale evidence', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'approve-merge');
  repo.write('src/app.js', 'export const app = 2;\n');
  const out = refusal(repo.gov('approve', 'approve-merge', '--by', 'alice'));
  assert.match(out.refused, /can't approve with missing, stale or failed evidence/);
  assert.equal(repo.record('DEMO-1').phase, 'approve-merge');
});

test('gates: agent as approver', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'approve-plan');
  for (const name of ['planner', 'Writer', 'tester', 'dep-check', 'planner-archive']) assert.match(refusal(repo.gov('approve', 'approve-plan', '--by', name)).refused, /a person decides/);
  assert.match(refusal(repo.gov('reject', 'approve-plan', '--by', 'planner', '--reason', 'no')).refused, /a person decides/);
  assert.equal(repo.gov('approve', 'approve-plan').status, 2);
  assert.equal(repo.gov('approve', 'approve-plan', '--by', '  ').status, 2);
  assert.equal(repo.gov('approve', '--by', 'alice').status, 2);
  assert.equal(repo.gov('except', '--rule', 'X', '--reason', 'y', '--by', 'alice', '--until', 'soon').status, 2);
});

test('gates: sign-off', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'major', 'approve-plan');
  assert.match(refusal(repo.gov('approve', 'approve-plan', '--by', 'alice')).refused, /gate approve-plan needs --consumers/);
  ok(repo.gov('approve', 'approve-plan', '--by', 'alice', '--consumers', 'team A'));
  assert.equal(repo.record('DEMO-1').gates[0].consumers, 'team A');
});

test('status: after a gate', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'code');
  const s = ok(repo.gov('status'));
  assert.equal(s.gates.length, 1);
  assert.match(s.gates[0], /^approve-plan:approved by alice \(\d{4}-\d\d-\d\dT\d\d:\d\d\)$/);
});

test('reject: default return in a short lane', (t) => {
  const flow = packFlow();
  flow.lanes.short = { phases: ['propose', 'accept'] };
  flow.laneOrder = ['look', 'short', 'small', 'full', 'major'];
  flow.returns.accept = 'approve-plan';
  const repo = makeRepo(t, { flow });
  walk(repo, 'short', 'accept');
  const out = ok(repo.gov('reject', 'accept', '--by', 'alice', '--reason', 'needs a tweak'));
  assert.equal(out.returnedTo, 'propose');
  const r = repo.record('DEMO-1');
  assert.equal(r.metrics.phases.propose.visits, 2);
  assert.equal(r.metrics.phases.propose.completedAt, null);
  assert.equal(r.gates.at(-1).returnTo, 'propose');
});

test('reject: going forward', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'approve-plan');
  assert.match(refusal(repo.gov('reject', 'approve-plan', '--by', 'alice', '--reason', 'x', '--to', 'build')).refused, /can only go back/);
  assert.match(refusal(repo.gov('reject', 'approve-plan', '--by', 'alice', '--reason', 'x', '--to', 'nope')).refused, /isn't in lane full/);
});

/** The made-up flow whose review sends the work back to the code on a fail. */
function reviewReturns(maxRetries) {
  const flow = packFlow();
  flow.maxRetries = maxRetries;
  flow.phases.find((p) => p.id === 'review').onFail = 'return';
  return flow;
}

test('on fail: audit sends the task back', (t) => {
  const repo = makeRepo(t, { flow: reviewReturns(2) });
  walk(repo, 'full', 'review');
  repo.writeEv('demo-1-new-thing', 'reviewer', { status: 'fail' });
  const out = refusal(repo.gov('complete', 'review'));
  assert.equal(out.returnedTo, 'code');
  const r = repo.record('DEMO-1');
  assert.equal(r.phase, 'code');
  assert.ok(r.history.some((h) => h.event === 'complete-refused' && h.phase === 'review'));
  assert.equal(r.metrics.phases.code.completedAt, null);
  assert.equal(r.metrics.phases.build.completedAt, null);
});

test('on fail: over the limit, it stays', (t) => {
  const repo = makeRepo(t, { flow: reviewReturns(1) });
  walk(repo, 'full', 'review');
  repo.writeEv('demo-1-new-thing', 'reviewer', { status: 'fail' });
  assert.equal(refusal(repo.gov('complete', 'review')).returnedTo, 'code');
  ok(repo.gov('complete', 'code'));
  ok(repo.gov('complete', 'build'));
  const second = refusal(repo.gov('complete', 'review'));
  assert.equal(second.returnedTo, undefined);
  assert.equal(repo.record('DEMO-1').phase, 'review');
});

test('on fail: covered fail and another reason', (t) => {
  const repo = makeRepo(t, { flow: reviewReturns(2) });
  walk(repo, 'full', 'review');
  repo.writeEv('demo-1-new-thing', 'reviewer', blocker);
  ok(repo.gov('except', '--rule', 'SEC-1', '--reason', 'known', '--by', 'alice'));
  repo.write('src/app.js', 'export const app = 2;\n');
  // refused for the stale code evidence, not for the review's covered fail: it stays
  assert.equal(refusal(repo.gov('complete', 'review')).returnedTo, undefined);
  assert.equal(repo.record('DEMO-1').phase, 'review');
});

test('on fail: default stays', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'review');
  repo.writeEv('demo-1-new-thing', 'reviewer', { status: 'fail' });
  refusal(repo.gov('complete', 'review'));
  assert.equal(repo.record('DEMO-1').phase, 'review');
});

test('lane: raise and lower', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'small', 'code');
  const up = ok(repo.gov('lane', 'full', '--by', 'alice', '--reason', 'bigger than it looked'));
  assert.deepEqual([up.from, up.phase], ['small', 'approve-plan']);
  assert.equal(repo.record('DEMO-1').history.filter((h) => h.event === 'lane-changed').length, 1);
  assert.match(refusal(repo.gov('lane', 'small', '--by', 'alice')).refused, /needs --allow-downgrade/);
  assert.equal(ok(repo.gov('lane', 'small', '--by', 'alice', '--allow-downgrade')).lane, 'small');
  assert.equal(repo.record('DEMO-1').phase, 'code');
});

test('lane: every phase of the new lane done', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'approve-merge');
  const visits = repo.record('DEMO-1').metrics.phases.review.visits;
  const out = ok(repo.gov('lane', 'look', '--by', 'alice', '--allow-downgrade'));
  assert.equal(out.phase, null);
  const r = repo.record('DEMO-1');
  assert.equal(r.status, 'ready-to-close');
  assert.equal(r.metrics.phases.review.visits, visits);
});
