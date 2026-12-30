import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

/** Starts DEMO-1 in a lane of the made-up pack (unless started) and brings it to `phase`, writing each phase's evidence. */
function walk(repo, lane, phase) {
  const { dir, gov, write, writeEv, record } = repo;
  if (!existsSync(join(dir, '.demo/governance/DEMO-1.json'))) ok(gov('start', '--ticket', 'DEMO-1', '--lane', lane));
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

// ---------- freezing, scope, close and audit

const bump = (repo, version) => {
  repo.write('package.json', `{\n  "name": "demo-app",\n  "version": "${version}"\n}\n`);
  repo.write('conf/app.yaml', `name: demo-app\nversion: ${version}\n`);
};
/** Archives the change the way the close agent would, and leaves its evidence. */
function archive(repo, change) {
  mkdirSync(join(repo.dir, `openspec/changes/archive/2026-12-21-${change}`), { recursive: true });
  rmSync(join(repo.dir, `openspec/changes/${change}`), { recursive: true, force: true });
  repo.writeEv(change, 'planner-archive');
}

test('freeze: version bump allowed', (t) => {
  const repo = makeRepo(t);
  const change = walk(repo, 'full', 'release');
  bump(repo, '1.0.1');
  repo.write('README.md', '# Demo\n\nNow with notes.\n');
  repo.writeEv(change, 'releaser');
  assert.equal(ok(repo.gov('complete', 'release')).nextPhase, 'accept');
});

test('freeze: other change refused', (t) => {
  const repo = makeRepo(t);
  const change = walk(repo, 'full', 'release');
  repo.writeEv(change, 'releaser');
  repo.write('package.json', '{\n  "name": "evil-app",\n  "version": "1.0.0"\n}\n');
  assert.ok(refusal(repo.gov('complete', 'release')).missing.includes('package.json changed after gate approve-merge was approved'));
  repo.write('package.json', '{\n  "name": "demo-app",\n  "version": "1.0.0"\n}\n');
  repo.write('.demo/profile.json', JSON.stringify({ git: { baseBranch: 'develop' }, hacked: true }));
  assert.ok(refusal(repo.gov('complete', 'release')).missing.includes('.demo/profile.json changed after gate approve-merge was approved'));
  // an ignored file never counts as changed (stamps still see it, so the evidence comes after)
  repo.write('.demo/profile.json', JSON.stringify({ git: { baseBranch: 'develop' } }, null, 2));
  repo.write('.idea/workspace.xml', '<x/>');
  repo.writeEv(change, 'releaser');
  ok(repo.gov('complete', 'release'));
});

test('freeze: after a merge', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'code');
  repo.write('src/app.js', 'export const app = 2;\n');
  walk(repo, 'full', null);
  assert.ok(repo.record('DEMO-1').gates.find((g) => g.phase === 'approve-merge').snapshot['src/app.js']);
  ok(repo.gov('audit'));
  repo.run('git', ['add', '-A']);
  repo.run('git', ['commit', '-q', '-m', 'feat: demo change']);
  repo.run('git', ['switch', '-q', 'develop']);
  assert.equal(repo.run('git', ['merge', '-q', '--no-ff', '-m', 'merge DEMO-1', 'DEMO-1/new-thing']).status, 0);
  // the branch is in the base now, so nothing differs from it; the frozen file is still compared with the snapshot
  ok(repo.gov('audit', '--ticket', 'DEMO-1'));
  repo.write('src/app.js', 'export const app = 99;\n');
  repo.run('git', ['commit', '-q', '-am', 'fix: later change']);
  const after = refusal(repo.gov('audit', '--ticket', 'DEMO-1'));
  assert.ok(after.issues.some((i) => i.includes('src/app.js')), after.issues.join('\n'));
});

test('scope: unmentioned file', (t) => {
  const repo = makeRepo(t);
  const change = walk(repo, 'full', 'code');
  repo.write(`openspec/changes/${change}/tasks.md`, '- [ ] 1.1 Change src/app.js\n');
  repo.write('src/app.js', 'export const app = 2;\n');
  repo.write('test/app.test.js', 'ok\n');
  ok(repo.gov('scope'));
  repo.write('src/other.js', 'x\n');
  const r = repo.gov('scope');
  assert.equal(r.status, 1);
  assert.deepEqual(json(r).unmapped, ['src/other.js']);
});

test('scope: without SDD', (t) => {
  const flow = packFlow();
  flow.sdd = 'none';
  const propose = flow.phases.find((p) => p.id === 'propose');
  delete propose.files;
  delete propose.filesExceptLanes;
  delete flow.close.check;
  const repo = makeRepo(t, { flow });
  ok(repo.gov('start', '--ticket', 'DEMO-1', '--lane', 'full'));
  assert.match(refusal(repo.gov('scope')).refused, /doesn't use SDD/);
});

test('close: closing', (t) => {
  const repo = makeRepo(t);
  const change = walk(repo, 'full', null);
  assert.equal(repo.record('DEMO-1').status, 'closing');
  const n = ok(repo.gov('next'));
  assert.deepEqual([n.agent, n.mode, n.evidence], ['planner', 'archive', ['planner-archive']]);
  const early = refusal(repo.gov('close'));
  assert.deepEqual(early.missing, ['missing evidence planner-archive.json', `openspec/changes/archive/*-${change} was not found`]);
  archive(repo, change);
  assert.equal(ok(repo.gov('close')).closed, 'DEMO-1');
  assert.equal(repo.record('DEMO-1').status, 'closed');
});

test('close: check not met or too early', (t) => {
  const flow = packFlow();
  flow.close.check.absent = ['openspec/changes/{changeId}'];
  const repo = makeRepo(t, { flow });
  walk(repo, 'full', 'code');
  assert.match(refusal(repo.gov('close')).refused, /closes only once the lane has ended/);
  // a lane without a close step closes without checks
  const look = makeRepo(t, { flow });
  walk(look, 'look', null);
  assert.equal(look.record('DEMO-1').status, 'ready-to-close');
  assert.equal(ok(look.gov('close')).closed, 'DEMO-1');

  const other = makeRepo(t, { flow });
  const change = walk(other, 'full', null);
  mkdirSync(join(other.dir, `openspec/changes/archive/2026-12-21-${change}`), { recursive: true });
  other.writeEv(change, 'planner-archive');
  assert.deepEqual(refusal(other.gov('close')).missing, [`openspec/changes/${change} still exists`]);
});

test('audit: clean after closing', (t) => {
  const repo = makeRepo(t);
  const change = walk(repo, 'full', null);
  archive(repo, change);
  ok(repo.gov('close'));
  const a = ok(repo.gov('audit'));
  assert.deepEqual(a.issues, []);
});

test('closed: changed before closing', (t) => {
  const repo = makeRepo(t);
  const change = walk(repo, 'full', null);
  archive(repo, change);
  repo.write('src/app.js', 'export const app = 2;\n');
  const message = 'src/app.js changed after gate approve-merge was approved';
  assert.deepEqual(ok(repo.gov('close')).warnings, [message]);
  assert.equal(repo.record('DEMO-1').status, 'closed');
  repo.write('src/app.js', 'export const app = 1;\n');
  assert.deepEqual(refusal(repo.gov('audit')).issues, [message]);
  repo.run('git', ['switch', '-q', '-c', 'DEMO-2/other']);
  assert.deepEqual(refusal(repo.gov('audit', '--ticket', 'DEMO-1')).issues, [message]);
});

/** A change that edited src/app.js, closed and committed on its branch; with `merge`, on develop with the branch merged. */
function closed(t, { merge = false } = {}) {
  const repo = makeRepo(t);
  walk(repo, 'full', 'code');
  repo.write('src/app.js', 'export const app = 2;\n');
  archive(repo, walk(repo, 'full', null));
  assert.deepEqual(ok(repo.gov('close')).warnings, []);
  const commit = (message) => { repo.run('git', ['add', '-A']); assert.equal(repo.run('git', ['commit', '-q', '-m', message]).status, 0); };
  commit('feat: demo change');
  if (merge) {
    repo.run('git', ['switch', '-q', 'develop']);
    assert.equal(repo.run('git', ['merge', '-q', '--no-ff', '-m', 'merge DEMO-1', 'DEMO-1/new-thing']).status, 0);
  }
  return { ...repo, commit, audit: () => repo.gov('audit', '--ticket', 'DEMO-1'), edit: () => repo.write('src/app.js', 'export const app = 99;\n') };
}
const APP_CHANGED = ['src/app.js changed after gate approve-merge was approved'];

test('closed: later commit on the base branch', (t) => {
  const { audit, edit, commit } = closed(t, { merge: true });
  edit();
  commit('fix: later change');
  assert.deepEqual(ok(audit()), { ok: true, ticket: 'DEMO-1', lane: 'full', status: 'closed', issues: [] });
});

test("closed: another change's branch", (t) => {
  const { audit, edit, commit, run, write } = closed(t, { merge: true });
  run('git', ['switch', '-q', '-c', 'DEMO-2/other']);
  edit();
  write('src/new.js', 'export const other = 1;\n');
  ok(audit());
  commit('feat: other change');
  ok(audit());
});

test('closed: its own branch', (t) => {
  const { audit, edit, commit } = closed(t);
  ok(audit());
  edit();
  assert.deepEqual(refusal(audit()).issues, APP_CHANGED);
  commit('fix: not reviewed');
  assert.deepEqual(refusal(audit()).issues, APP_CHANGED);
});

test('closed: uncommitted edit on the base branch', (t) => {
  const { audit, edit, write, run } = closed(t, { merge: true });
  edit();
  assert.deepEqual(refusal(audit()).issues, APP_CHANGED);
  run('git', ['add', '-A']);
  assert.deepEqual(refusal(audit()).issues, APP_CHANGED);
  write('src/new.js', 'export const other = 1;\n');
  assert.equal(refusal(audit()).issues.length, 2);
});

test('closed: uncommitted rename on the base branch', (t) => {
  const { audit, run } = closed(t, { merge: true });
  assert.equal(run('git', ['mv', 'src/app.js', 'openspec/moved.js']).status, 0);
  assert.deepEqual(refusal(audit()).issues, APP_CHANGED);
});

const DEPS = '{\n  "name": "demo-app",\n  "version": "1.0.0",\n  "dependencies": { "left": "1.0.0" }\n}\n';

test("closed: another change's dependencies", (t) => {
  const { audit, commit, run, write } = closed(t, { merge: true });
  run('git', ['switch', '-q', '-c', 'DEMO-2/other']);
  write('package.json', DEPS);
  assert.deepEqual(ok(audit()).issues, []);
  commit('feat: add a dependency');
  assert.deepEqual(ok(audit()).issues, []);
});

test('closed: later profile', (t) => {
  const repo = makeRepo(t);
  const profile = (required) => repo.write('.demo/profile.json', JSON.stringify({ git: { baseBranch: 'develop' }, tests: { required } }));
  profile(false);
  const change = walk(repo, 'full', null);
  archive(repo, change);
  rmSync(join(repo.dir, `.demo/runs/${change}/tester.json`));
  assert.deepEqual(ok(repo.gov('close')).warnings, []);
  repo.run('git', ['switch', '-q', '-c', 'DEMO-2/other']);
  profile(true);
  assert.deepEqual(ok(repo.gov('audit', '--ticket', 'DEMO-1')).issues, []);
});

test('closed: its own dependencies, after a merge', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'code');
  repo.write('package.json', DEPS);
  repo.writeEv('demo-1-new-thing', 'dep-check');
  const change = walk(repo, 'full', null);
  archive(repo, change);
  repo.run('git', ['add', '-A']);
  repo.run('git', ['commit', '-q', '-m', 'feat: demo change']);
  repo.run('git', ['switch', '-q', 'develop']);
  assert.equal(repo.run('git', ['merge', '-q', '--no-ff', '-m', 'merge DEMO-1', 'DEMO-1/new-thing']).status, 0);
  // nothing differs from the base now, but the change did need that evidence
  ok(repo.gov('close', '--ticket', 'DEMO-1'));
  ok(repo.gov('audit', '--ticket', 'DEMO-1'));
  rmSync(join(repo.dir, `.demo/runs/${change}/dep-check.json`));
  assert.deepEqual(refusal(repo.gov('audit', '--ticket', 'DEMO-1')).issues, [`phase code: missing evidence dep-check.json in .demo/runs/${change}/`]);
});

test('closed: older record', (t) => {
  const { dir, audit, edit, run, write, record } = closed(t, { merge: true });
  const { frozenAtClose, evidenceAtClose, ...older } = record('DEMO-1');
  assert.deepEqual([frozenAtClose, evidenceAtClose], [[], { code: ['tester'] }]);
  writeFileSync(join(dir, '.demo/governance/DEMO-1.json'), JSON.stringify(older));
  run('git', ['switch', '-q', '-c', 'DEMO-2/other']);
  edit();
  write('package.json', DEPS);
  const a = ok(audit());
  assert.deepEqual(a.issues, []);
  assert.match(a.note, /DEMO-1\/new-thing/);
  run('git', ['stash', '-q']);
  run('git', ['switch', '-q', 'DEMO-1/new-thing']);
  assert.equal(ok(audit()).note, undefined);
});

test('audit: problems found', (t) => {
  const repo = makeRepo(t);
  const change = walk(repo, 'full', 'build');
  ok(repo.gov('except', '--rule', 'OLD-1', '--reason', 'was fine', '--by', 'alice', '--until', '2000-01-01'));
  rmSync(join(repo.dir, `.demo/runs/${change}/writer.json`));
  const a = refusal(repo.gov('audit'));
  assert.ok(a.issues.includes(`phase code: missing evidence writer.json in .demo/runs/${change}/`), a.issues.join('\n'));
  assert.ok(a.issues.includes('expired exceptions: OLD-1'), a.issues.join('\n'));
});

// ---------- per-task phases and the retry limit

/** A made-up flow that codes and reviews once per task, then approves the merge. */
function perTask() {
  const flow = packFlow();
  const byId = Object.fromEntries(flow.phases.map((p) => [p.id, p]));
  flow.unit = 'task';
  flow.phases = [byId.propose, byId['approve-plan'],
    { id: 'each-task', name: 'Each task', type: 'per-task', phases: [{ id: 'code', name: 'Code', type: 'agent', agent: 'writer' }, byId.review] },
    { ...byId['approve-merge'], summaryOf: ['each-task'], freezesCode: false }];
  flow.lanes = { look: { phases: ['propose'] }, full: {} };
  flow.laneOrder = ['look', 'full'];
  flow.returns = { 'approve-plan': 'propose', review: 'code', 'approve-merge': 'each-task' };
  delete flow.freeze;
  return flow;
}
const TASKS = '# Tasks\n\n- [ ] 1.1 Change src/app.js\n- [ ] 1.2 Write the notes (test: none — docs only)\n';

/** Brings a per-task change to the code of its first task. */
function toFirstTask(repo) {
  const change = 'demo-1-new-thing';
  ok(repo.gov('start', '--ticket', 'DEMO-1', '--lane', 'full'));
  repo.write(`openspec/changes/${change}/proposal.md`, '# P\n');
  repo.write(`openspec/changes/${change}/tasks.md`, TASKS);
  repo.writeEv(change, 'planner');
  ok(repo.gov('complete', 'propose'));
  ok(repo.gov('approve', 'approve-plan', '--by', 'alice'));
  return change;
}
const doTask = (repo, change, task) => {
  repo.writeEv(change, 'writer', { task });
  ok(repo.gov('complete', 'code'));
  repo.writeEv(change, 'reviewer', { task });
  return ok(repo.gov('complete', 'review'));
};

test('per task: two tasks', (t) => {
  const repo = makeRepo(t, { flow: perTask() });
  const change = toFirstTask(repo);
  const first = ok(repo.gov('next'));
  assert.deepEqual([first.phase, first.task.id], ['code', '1.1']);
  assert.deepEqual(first.requiredEvidence, [`.demo/runs/${change}/task-1.1/writer.json`]);
  const after = doTask(repo, change, '1.1');
  assert.equal(after.nextPhase, 'code');
  const second = ok(repo.gov('next'));
  assert.deepEqual(second.task, { id: '1.2', text: 'Write the notes', done: false, test: 'none', reason: 'docs only' });
  // task 1.1's evidence doesn't count for task 1.2
  assert.deepEqual(refusal(repo.gov('complete', 'code')).missing, [`missing evidence writer.json in .demo/runs/${change}/task-1.2/`]);
  assert.equal(doTask(repo, change, '1.2').nextPhase, 'approve-merge');
  assert.deepEqual(repo.record('DEMO-1').doneTasks, ['1.1', '1.2']);
});

test('per task: earlier task\'s evidence at the gate', (t) => {
  const repo = makeRepo(t, { flow: perTask() });
  const change = toFirstTask(repo);
  doTask(repo, change, '1.1');
  repo.write('src/app.js', 'export const app = 2;\n');
  doTask(repo, change, '1.2');
  const gate = ok(repo.gov('next'));
  assert.deepEqual(gate.testExceptions, [{ task: '1.2', test: 'none', reason: 'docs only' }]);
  assert.ok(gate.summary.includes('- task 1.2: test none — docs only'));
  // the latest task's evidence is still checked in full
  repo.write('src/app.js', 'export const app = 3;\n');
  assert.ok(refusal(repo.gov('approve', 'approve-merge', '--by', 'alice')).missing.some((m) => m.startsWith('writer: evidence is out of date')));
  repo.write('src/app.js', 'export const app = 2;\n');
  // an earlier task's evidence must still be there, and not failed
  const kept = readFileSync(join(repo.dir, `.demo/runs/${change}/task-1.1/writer.json`), 'utf8');
  rmSync(join(repo.dir, `.demo/runs/${change}/task-1.1/writer.json`));
  assert.ok(refusal(repo.gov('approve', 'approve-merge', '--by', 'alice')).missing.includes(`task 1.1: missing evidence writer.json in .demo/runs/${change}/task-1.1/`));
  assert.ok(refusal(repo.gov('audit')).issues.includes(`phase code: task 1.1: missing evidence writer.json in .demo/runs/${change}/task-1.1/`));
  repo.write(`.demo/runs/${change}/task-1.1/writer.json`, kept.replace('"status": "pass"', '"status": "blocked"'));
  assert.ok(refusal(repo.gov('approve', 'approve-merge', '--by', 'alice')).missing.includes('task 1.1: writer: status blocked'));
  repo.write(`.demo/runs/${change}/task-1.1/writer.json`, kept);
  ok(repo.gov('approve', 'approve-merge', '--by', 'alice'));
});

test('per task: return to the group', (t) => {
  const repo = makeRepo(t, { flow: perTask() });
  const change = toFirstTask(repo);
  doTask(repo, change, '1.1');
  doTask(repo, change, '1.2');
  repo.write(`openspec/changes/${change}/tasks.md`, TASKS.replace('- [ ] 1.1', '- [x] 1.1'));
  const back = ok(repo.gov('reject', 'approve-merge', '--by', 'alice', '--reason', 'the notes are thin'));
  assert.equal(back.returnedTo, 'each-task');
  const r = repo.record('DEMO-1');
  assert.deepEqual([r.phase, r.task, r.doneTasks], ['code', '1.2', []]);
});

test('per task: back to before the group', (t) => {
  const repo = makeRepo(t, { flow: perTask() });
  const change = toFirstTask(repo);
  doTask(repo, change, '1.1');
  doTask(repo, change, '1.2');
  ok(repo.gov('reject', 'approve-merge', '--by', 'alice', '--reason', 'rethink', '--to', 'propose'));
  ok(repo.gov('complete', 'propose'));
  ok(repo.gov('approve', 'approve-plan', '--by', 'alice'));
  const r = repo.record('DEMO-1');
  assert.deepEqual([r.phase, r.task, r.doneTasks], ['code', '1.1', []]);
});

test('per task: without tasks.md', (t) => {
  const repo = makeRepo(t, { flow: perTask() });
  const change = 'demo-1-new-thing';
  ok(repo.gov('start', '--ticket', 'DEMO-1', '--lane', 'full'));
  repo.write(`openspec/changes/${change}/proposal.md`, '# P\n');
  repo.writeEv(change, 'planner');
  ok(repo.gov('complete', 'propose'));
  ok(repo.gov('approve', 'approve-plan', '--by', 'alice'));
  // one task, "1", and the group runs once
  assert.equal(ok(repo.gov('next')).task.id, '1');
  assert.equal(doTask(repo, change, '1').nextPhase, 'approve-merge');
});


test('retries: over the limit', (t) => {
  const repo = makeRepo(t);
  ok(repo.gov('start', '--ticket', 'DEMO-1', '--lane', 'full'));
  repo.write('openspec/changes/demo-1-new-thing/proposal.md', '# P\n');
  for (let i = 0; i < 2; i++) refusal(repo.gov('complete', 'propose'));
  assert.equal(ok(repo.gov('next')).askPerson, undefined);
  refusal(repo.gov('complete', 'propose'));
  const n = ok(repo.gov('next'));
  assert.equal(n.askPerson, true);
  assert.match(n.message, /phase propose had 3 KO in a row \(at most 2\): stop and ask a person/);
  // once the phase completes, the count starts again, even after going back to it
  repo.writeEv('demo-1-new-thing', 'planner');
  ok(repo.gov('complete', 'propose'));
  ok(repo.gov('reject', 'approve-plan', '--by', 'alice', '--reason', 'again'));
  assert.equal(ok(repo.gov('next')).askPerson, undefined);
});

// ---------- time and iterations of every visit
/** Makes the visit in progress start some minutes earlier, instead of waiting. */
function age(repo, minutes) {
  const r = repo.record('DEMO-1');
  const m = r.metrics.phases[r.phase];
  m.enteredAt = new Date(Date.parse(m.enteredAt) - minutes * 60000).toISOString();
  repo.write('.demo/governance/DEMO-1.json', JSON.stringify(r, null, 2));
}
const metricsOf = (repo, phase) => ok(repo.gov('status')).metrics[phase];

test('metrics: rejected gate', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'full', 'approve-plan');
  age(repo, 10);
  ok(repo.gov('reject', 'approve-plan', '--by', 'alice', '--reason', 'unclear'));
  assert.equal(repo.record('DEMO-1').metrics.phases['approve-plan'].completedAt, null);
  walk(repo, 'full', 'approve-plan');
  age(repo, 5);
  ok(repo.gov('approve', 'approve-plan', '--by', 'alice'));
  assert.equal(metricsOf(repo, 'approve-plan').minutes, 15);
});

test('metrics: iterations of a rejected phase', (t) => {
  const repo = makeRepo(t);
  const change = walk(repo, 'full', 'build');
  repo.write(`.demo/runs/${change}/iterations.json`, JSON.stringify({ runs: [{}, {}] }));
  ok(repo.gov('reject', 'build', '--by', 'alice', '--reason', 'broken'));
  assert.equal(metricsOf(repo, 'build').iterations, 2);
  assert.equal(repo.record('DEMO-1').metrics.phases.build.completedAt, null);
});

test('metrics: sent back by itself', (t) => {
  const repo = makeRepo(t, { flow: reviewReturns(2) });
  const change = walk(repo, 'full', 'review');
  age(repo, 10);
  repo.writeEv(change, 'reviewer', { status: 'fail' });
  assert.equal(refusal(repo.gov('complete', 'review')).returnedTo, 'code');
  assert.equal(metricsOf(repo, 'review').minutes, 10);
  assert.equal(repo.record('DEMO-1').metrics.phases.review.completedAt, null);
});

test('metrics: left by a lane change', (t) => {
  const repo = makeRepo(t);
  walk(repo, 'small', 'code');
  age(repo, 10);
  assert.equal(ok(repo.gov('lane', 'full', '--by', 'alice', '--reason', 'bigger')).phase, 'approve-plan');
  assert.equal(metricsOf(repo, 'code').minutes, 10);
  assert.equal(repo.record('DEMO-1').metrics.phases.code.completedAt, null);
  // the new lane has ended: the phase is left too
  walk(repo, 'full', 'approve-merge');
  age(repo, 10);
  assert.equal(ok(repo.gov('lane', 'look', '--by', 'alice', '--allow-downgrade')).phase, null);
  assert.equal(metricsOf(repo, 'approve-merge').minutes, 10);
});

test('metrics: lane change that stays', (t) => {
  const repo = makeRepo(t);
  const change = walk(repo, 'full', 'code');
  age(repo, 10);
  assert.equal(ok(repo.gov('lane', 'major', '--by', 'alice', '--reason', 'breaking')).phase, 'code');
  for (const agent of ['writer', 'tester']) repo.writeEv(change, agent);
  ok(repo.gov('complete', 'code'));
  assert.equal(metricsOf(repo, 'code').minutes, 10);
});
