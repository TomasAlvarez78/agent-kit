import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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
