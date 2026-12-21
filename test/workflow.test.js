import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadWorkflow, resolve, changeId, branchName, retryDecision, slug, WorkflowError } from '../lib/workflow.mjs';

const agent = (id, extra = {}) => ({ id, name: id, type: 'agent', agent: `${id}-agent`, ...extra });
const gate = (id, extra = {}) => ({ id, name: id, type: 'gate', ...extra });
const minimal = (extra = {}) => ({ version: 1, name: 'demo', phases: [agent('draft')], ...extra });

/** Loads a file that must fail, and returns its error messages. */
function errorsOf(file) {
  try {
    loadWorkflow(file);
  } catch (e) {
    assert.ok(e instanceof WorkflowError, `expected a WorkflowError, got ${e}`);
    return e.errors;
  }
  assert.fail('expected loading to fail');
}
const hasError = (errors, ...parts) =>
  assert.ok(errors.some((m) => parts.every((p) => m.includes(p))), `no error with ${parts.join(' + ')} in:\n${errors.join('\n')}`);

test('defaults: minimal file', () => {
  const wf = loadWorkflow(minimal());
  assert.equal(wf.ticket, false);
  assert.equal(wf.sdd, 'openspec');
  assert.equal(wf.tests, 'after');
  assert.equal(wf.unit, 'change');
  assert.equal(wf.auditor, 'none');
  assert.deepEqual(wf.checks, []);
  assert.equal(wf.maxRetries, 2);
  assert.equal(wf.isolation, 'worktree');
  assert.equal(wf.stateDir, '.agents/demo');
  assert.equal(wf.language, 'es');
  assert.deepEqual(wf.targets, ['claude']);
  assert.deepEqual(wf.returns, {});
  assert.equal(wf.close, null);
  assert.deepEqual(wf.lanes, { default: {} });
  assert.deepEqual(wf.phases[0].evidence, ['draft-agent']);
});

test('defaults: given value wins', () => {
  const wf = loadWorkflow(JSON.stringify(minimal({ tests: 'first' })));
  assert.equal(wf.tests, 'first');
  assert.equal(wf.unit, 'change');
  assert.equal(wf.maxRetries, 2);
});

test('errors: unknown top-level field', () => {
  hasError(errorsOf(minimal({ tickets: true })), '`tickets`', 'unknown');
});

test('errors: unknown phase field', () => {
  hasError(errorsOf(minimal({ phases: [agent('draft', { agnet: 'x' })] })), 'phase "draft"', 'agnet');
});

test('errors: value outside the allowed ones', () => {
  hasError(errorsOf(minimal({ tests: 'sometimes' })), '`tests`', '"first"', '"after"');
});

test('errors: wrong type', () => {
  for (const maxRetries of ['2', -1]) hasError(errorsOf(minimal({ maxRetries })), '`maxRetries`', 'whole number of 0 or more');
});

test('errors: duplicate id', () => {
  const phases = [agent('code'), { id: 'each', name: 'Each', type: 'per-task', phases: [agent('code')] }];
  hasError(errorsOf(minimal({ phases })), 'phase "code"', 'twice');
});

test('errors: unknown phase id', () => {
  hasError(errorsOf(minimal({ returns: { draft: 'nope' } })), '"nope"');
  hasError(errorsOf(minimal({ lanes: { fast: { phases: ['ghost'] } } })), '"ghost"');
  hasError(errorsOf(minimal({ phases: [agent('draft'), gate('ok', { summaryOf: ['missing'] })] })), '"missing"');
});

test('errors: several mistakes', () => {
  const errors = errorsOf(minimal({ tests: 'sometimes', unit: 'commit' }));
  hasError(errors, '`tests`');
  hasError(errors, '`unit`');
});

test('pack data', () => {
  const notes = { owner: 'team', tags: ['a'] };
  assert.deepEqual(loadWorkflow(minimal({ 'x-notes': notes }))['x-notes'], notes);
});

test('phase types: agent phase without an agent', () => {
  hasError(errorsOf(minimal({ phases: [{ id: 'draft', name: 'Draft', type: 'agent' }] })), 'phase "draft"', '`agent`');
});

test('phase types: check phase with nothing to run', () => {
  const phases = [{ id: 'tests', name: 'Tests', type: 'check' }];
  hasError(errorsOf(minimal({ phases })), 'phase "tests"', '`command`');
  assert.doesNotThrow(() => loadWorkflow(minimal({ phases, checks: ['npm test'] })));
});

test('phase types: nested group', () => {
  const inner = { id: 'inner', name: 'Inner', type: 'per-task', phases: [agent('code')] };
  const phases = [{ id: 'outer', name: 'Outer', type: 'per-task', phases: [inner] }];
  hasError(errorsOf(minimal({ phases })), 'phase "inner"', '"outer"');
});

test('phase types: bad steps', () => {
  for (const steps of [[], ['writer', '{auditor}']]) {
    hasError(errorsOf(minimal({ phases: [agent('draft', { steps })] })), 'phase "draft"', '`steps`');
  }
});

test('errors: wrong types are reported, never thrown as a crash', () => {
  hasError(errorsOf(minimal({ phases: [agent('draft'), gate('ok', { summaryOf: 'draft' })] })), 'phase "ok"', '`summaryOf`');
  hasError(errorsOf(minimal({ phases: [agent('draft'), gate('ok', { summaryOf: 123 })] })), 'phase "ok"', '`summaryOf`');
  hasError(errorsOf(minimal({ checks: null, phases: [{ id: 't', name: 'T', type: 'check' }] })), '`checks`');
  for (const returns of [[], 42, 'draft', { draft: 1 }]) hasError(errorsOf(minimal({ returns })), '`returns`');
  hasError(errorsOf(minimal({ phases: [{ id: 'x', name: 'X', type: 'toString' }] })), 'phase "x"', '`type`');
  hasError(errorsOf(minimal({ constructor: 1 })), '`constructor`', 'unknown');
  hasError(errorsOf(minimal({ phases: [agent('draft', { maxMinutes: Infinity })] })), '`maxMinutes`');
  hasError(errorsOf(minimal({ phases: [agent('draft', { when: { tests: [] } })] })), '`when.tests`', 'empty');
});

test('errors: phases without an id are not reported as duplicates', () => {
  const errors = errorsOf(minimal({ phases: [{ name: 'A', type: 'gate' }, { name: 'B', type: 'gate' }] }));
  assert.ok(!errors.some((m) => m.includes('twice')), errors.join('\n'));
});

test('fixed rules: file tries to set the rules', () => {
  hasError(errorsOf(minimal({ fixedRules: { noPush: false } })), '`fixedRules`', 'belong to the engine');
});

test('fixed rules: agent on a gate', () => {
  for (const extra of [{ agent: 'bot' }, { steps: ['bot'] }]) {
    hasError(errorsOf(minimal({ phases: [agent('draft'), gate('ok', extra)] })), 'phase "ok"', 'decided by a person');
  }
});

test("fixed rules: can't be changed after loading", () => {
  const wf = loadWorkflow(minimal());
  assert.deepEqual(Object.keys(wf.fixedRules).sort(), ['evidenceIsNeverDeleted', 'gatesAreDecidedByAPerson', 'noCommitsOnProtectedBranches', 'noForce', 'noHardReset', 'noPush']);
  assert.ok(Object.values(wf.fixedRules).every((v) => v === true));
  assert.throws(() => { wf.fixedRules.noPush = false; }, TypeError);
  assert.throws(() => { delete wf.fixedRules.gatesAreDecidedByAPerson; }, TypeError);
  assert.throws(() => { wf.protectedBranches.pop(); }, TypeError);
  assert.equal(loadWorkflow(minimal()).fixedRules.noPush, true);
});

test('fixed rules: adding protected branches', () => {
  assert.deepEqual(loadWorkflow(minimal()).protectedBranches, ['main', 'master']);
  assert.deepEqual(loadWorkflow(minimal({ protectedBranches: ['develop'] })).protectedBranches, ['main', 'master', 'develop']);
  assert.deepEqual(loadWorkflow(minimal({ protectedBranches: ['main', 'develop'] })).protectedBranches, ['main', 'master', 'develop']);
});

test('state dir: path outside or reserved', () => {
  for (const stateDir of ['../state', 'a/../../state', '/tmp/state', 'C:\\state', '.', './', '.git/state', '.git', '.agents/skills', '.agents\\skills\\x', '',
    'C:state', 'C:..', 'c:.git', '.GIT/state', '.Agents/SKILLS', 'a/../b', null]) {
    hasError(errorsOf(minimal({ stateDir })), '`stateDir`');
  }
  assert.equal(loadWorkflow(minimal({ stateDir: '.agents\\demo\\' })).stateDir, '.agents/demo');
  assert.equal(loadWorkflow(minimal({ stateDir: './.state' })).stateDir, '.state');
});

test('state dir: reserved name', () => {
  hasError(errorsOf(minimal({ name: 'skills' })), '`name`', '.agents/skills/');
});

test('agy: settings', () => {
  const { audit } = loadWorkflow(minimal({ auditor: 'agy' }));
  assert.deepEqual(audit, { tool: 'agy', args: ['--mode', 'plan', '--sandbox'], copy: 'git-archive' });
  assert.throws(() => { audit.args.push('--dangerously-skip-permissions'); }, TypeError);
  assert.throws(() => { audit.copy = 'none'; }, TypeError);
  assert.equal(loadWorkflow(minimal()).audit, null);
});

test("agy: args can't be changed", () => {
  hasError(errorsOf(minimal({ auditor: 'agy', audit: { args: [] } })), '`audit`', 'unknown');
});

// A per-task flow shaped like design.md's example.
const taskFlow = (extra = {}) => ({
  version: 1,
  name: 'demo',
  unit: 'task',
  tests: 'first',
  auditor: 'agy',
  checks: ['npm test'],
  phases: [
    agent('propose', { when: { sdd: 'openspec' } }),
    gate('approve-proposal', { when: { sdd: 'openspec' }, summaryOf: ['propose'] }),
    { id: 'each-task', name: 'Each task', type: 'per-task', phases: [
      agent('test', { role: 'test', when: { tests: 'first' } }),
      agent('code', { role: 'code' }),
      { id: 'checks', name: 'Checks', type: 'check' },
      { id: 'audit', name: 'Audit', type: 'agent', agent: '{auditor}' },
    ] },
    gate('approve-merge', { summaryOf: ['each-task', 'propose'] }),
  ],
  lanes: { change: {}, fix: { phases: ['approve-merge', 'each-task'] } },
  ...extra,
});
const ids = (phases) => phases.map((p) => p.id);
const groupIn = (flow) => flow.phases.find((p) => p.type === 'per-task');

test('when: no SDD', () => {
  const flow = resolve(loadWorkflow(taskFlow({ unit: 'change', sdd: 'none' })), 'change');
  assert.deepEqual(ids(flow.phases), ['each-task', 'approve-merge']);
});

test('when: auditor replaced', () => {
  const audit = groupIn(resolve(loadWorkflow(taskFlow()), 'change')).phases.at(-1);
  assert.equal(audit.agent, 'agy');
  assert.deepEqual(audit.evidence, ['agy']);
});

test('when: no auditor', () => {
  const flow = resolve(loadWorkflow(taskFlow({ auditor: 'none' })), 'change');
  assert.deepEqual(ids(groupIn(flow).phases), ['test', 'code', 'checks']);
});

test('resolve: shape of a lane', () => {
  const flow = resolve(loadWorkflow(taskFlow()), 'fix');
  assert.deepEqual(Object.keys(flow).sort(), ['close', 'lane', 'phases', 'returns']);
  assert.equal(flow.lane, 'fix');
  assert.equal(flow.close, null);
});

test('when: a value that matches none is dropped, inside groups too', () => {
  const flow = resolve(loadWorkflow(taskFlow({ tests: 'after' })), 'change');
  assert.deepEqual(ids(groupIn(flow).phases), ['code', 'checks', 'audit']);
});

test('when: any of several values', () => {
  for (const tests of ['first', 'after']) {
    const wf = loadWorkflow(minimal({ tests, phases: [agent('draft', { when: { tests: ['first', 'after'] } })] }));
    assert.deepEqual(ids(resolve(wf, 'default').phases), ['draft']);
  }
});

test('lanes: short lane', () => {
  assert.deepEqual(ids(resolve(loadWorkflow(taskFlow()), 'fix').phases), ['each-task', 'approve-merge']);
  assert.deepEqual(ids(resolve(loadWorkflow(taskFlow()), 'change').phases), ['propose', 'approve-proposal', 'each-task', 'approve-merge']);
});

test('lanes: phase inside a group', () => {
  hasError(errorsOf(taskFlow({ lanes: { fix: { phases: ['code'] } } })), 'lane "fix"', '"code"', 'name the group');
});

test('lanes: empty lanes', () => {
  hasError(errorsOf(minimal({ lanes: {} })), '`lanes`');
  hasError(errorsOf(minimal({ lanes: { fast: { phases: [] } } })), 'lane "fast"');
  hasError(errorsOf(minimal({ lanes: { fast: { phases: 123 } } })), 'lane "fast"');
  hasError(errorsOf(minimal({ lanes: { fast: 'all' } })), 'lane "fast"');
  hasError(errorsOf(minimal({ lanes: { fast: { phase: ['draft'] } } })), 'lane "fast"', '"phase"');
});

test('lanes: unknown lane', () => {
  const wf = loadWorkflow(taskFlow());
  assert.throws(() => resolve(wf, 'hotfix'), (e) => e instanceof WorkflowError && /"hotfix".*change, fix/.test(e.message));
});

test('close: excepted lane', () => {
  const close = { agent: 'planner', mode: 'archive', exceptLanes: ['fix'], check: { absent: ['openspec/changes/{changeId}'] } };
  const wf = loadWorkflow(taskFlow({ close }));
  assert.equal(resolve(wf, 'fix').close, null);
  assert.deepEqual(resolve(wf, 'change').close, close);
});

test('close: unknown excepted lane', () => {
  hasError(errorsOf(taskFlow({ close: { agent: 'planner', exceptLanes: ['hotfix'] } })), '`close.exceptLanes`', '"hotfix"');
});

test('close: empty check', () => {
  hasError(errorsOf(taskFlow({ close: { agent: 'planner', check: {} } })), '`close.check`');
  hasError(errorsOf(taskFlow({ close: { agent: 'planner', check: { exists: [] } } })), '`close.check');
  hasError(errorsOf(taskFlow({ close: { mode: 'archive' } })), '`close.agent`');
  hasError(errorsOf(taskFlow({ close: { agent: 'planner', when: {} } })), '`close`', '"when"');
});

test('summary: dropped phase', () => {
  const wf = loadWorkflow(taskFlow());
  assert.deepEqual(resolve(wf, 'fix').phases.at(-1).summaryOf, ['each-task']);
  assert.deepEqual(resolve(wf, 'change').phases.at(-1).summaryOf, ['each-task', 'propose']);
});

test('per task: no group', () => {
  hasError(errorsOf(minimal({ unit: 'task' })), 'exactly one per-task phase');
});

test('per task: two groups', () => {
  const group = (id) => ({ id, name: id, type: 'per-task', phases: [agent(`${id}-code`)] });
  hasError(errorsOf(minimal({ unit: 'task', phases: [group('a'), group('b')] })), 'exactly one per-task phase');
});

test('per task: group with a condition', () => {
  const phases = [{ id: 'each', name: 'Each', type: 'per-task', when: { tests: 'first' }, phases: [agent('code')] }];
  hasError(errorsOf(minimal({ unit: 'task', phases })), 'phase "each"', '`when`');
});

test('per task: a lane may leave the group out', () => {
  const wf = loadWorkflow(taskFlow({ lanes: { change: {}, review: { phases: ['propose', 'approve-proposal'] } } }));
  assert.deepEqual(ids(resolve(wf, 'review').phases), ['propose', 'approve-proposal']);
});

test('per task: group left empty', () => {
  const phases = [agent('draft'), { id: 'each', name: 'Each', type: 'per-task', phases: [{ id: 'audit', name: 'Audit', type: 'agent', agent: '{auditor}' }] }];
  hasError(errorsOf(minimal({ unit: 'task', phases })), 'lane "default"', '"each"', 'no phases left');
  assert.deepEqual(ids(resolve(loadWorkflow(minimal({ phases })), 'default').phases), ['draft']);
});

test('returns: goes forward', () => {
  hasError(errorsOf(taskFlow({ returns: { code: 'audit' } })), '"code"', '"audit"', 'only goes back');
  hasError(errorsOf(taskFlow({ returns: { code: 'code' } })), '"code"', 'only goes back');
});

test('returns: declared target dropped', () => {
  const phases = [agent('write'), agent('draft-tests', { when: { tests: 'first' } }), gate('review')];
  const file = minimal({ phases, returns: { review: 'draft-tests' } });
  assert.deepEqual(resolve(loadWorkflow({ ...file, tests: 'after' }), 'default').returns, { review: 'write' });
  assert.deepEqual(resolve(loadWorkflow({ ...file, tests: 'first' }), 'default').returns, { review: 'draft-tests' });
});

test('returns: inside a group, and from a dropped source', () => {
  const group = { id: 'each', name: 'Each', type: 'per-task', phases: [agent('code'), agent('lint', { when: { tests: 'first' } }), agent('review')] };
  const file = minimal({ unit: 'task', phases: [agent('plan'), group, gate('ok')], returns: { review: 'lint', ok: 'plan' },
    lanes: { full: {}, quick: { phases: ['each'] } } });
  assert.deepEqual(resolve(loadWorkflow(file), 'full').returns, { review: 'code', ok: 'plan' });
  assert.deepEqual(resolve(loadWorkflow(file), 'quick').returns, { review: 'code' }, 'ok is not in the quick lane');
});

test('returns: nothing left', () => {
  const phases = [agent('draft-tests', { when: { tests: 'first' } }), gate('review')];
  hasError(errorsOf(minimal({ phases, returns: { review: 'draft-tests' } })), 'lane "default"', 'phase "review"', 'no phase left');
});

test('returns: into a group', () => {
  hasError(errorsOf(taskFlow({ returns: { 'approve-merge': 'code' } })), '"approve-merge"', '"code"', 'return to "each-task"');
  const flow = resolve(loadWorkflow(taskFlow({ returns: { 'approve-merge': 'each-task', audit: 'code', checks: 'code' } })), 'fix');
  assert.deepEqual(flow.returns, { 'approve-merge': 'each-task', audit: 'code', checks: 'code' });
});

test('returns: out of a group', () => {
  hasError(errorsOf(taskFlow({ returns: { audit: 'propose' } })), '"audit"', '"each-task"', 'not "propose"');
});

test('returns: null is a mistake, not an empty map', () => {
  hasError(errorsOf(minimal({ returns: null })), '`returns`');
});

test('tests first: code before the test', () => {
  const file = taskFlow();
  file.phases[2].phases[0].role = 'code';
  file.phases[2].phases[1].role = 'test';
  hasError(errorsOf(file), 'lane "change"', 'role "test"');
  const noTest = taskFlow({ unit: 'change' });
  noTest.phases[2].phases.shift();
  hasError(errorsOf(noTest), 'lane "fix"', 'phase "code"');
});

test('no SDD: OpenSpec file', () => {
  const phases = [agent('draft', { files: ['openspec/changes/{changeId}/proposal.md'] })];
  hasError(errorsOf(minimal({ sdd: 'none', phases })), 'phase "draft"', '"none"');
  assert.doesNotThrow(() => loadWorkflow(minimal({ sdd: 'none', phases: [agent('draft', { files: ['openspec/x.md'], when: { sdd: 'openspec' } }), agent('other')] })));
});

test('no SDD: close check', () => {
  const close = { agent: 'planner', check: { exists: ['openspec/changes/archive/*-{changeId}'] } };
  hasError(errorsOf(minimal({ sdd: 'none', close })), '`close.check.exists`');
  hasError(errorsOf(minimal({ sdd: 'none', close: { agent: 'planner', check: { absent: ['./x/../openspec/changes/{changeId}'] } } })), '`close.check.absent`');
  assert.doesNotThrow(() => loadWorkflow(minimal({ sdd: 'none', close: { agent: 'planner', check: { exists: ['docs/{changeId}.md'] } } })));
});

test('no SDD: tasks', () => {
  hasError(errorsOf(taskFlow({ sdd: 'none' })), '`unit`', '"task"', '"none"');
});

test('id: with a ticket', () => {
  const wf = loadWorkflow(minimal({ ticket: true }));
  assert.equal(changeId(wf, { ticket: 'abc-12' }), 'ABC-12');
  assert.equal(branchName(wf, { ticket: 'abc-12', title: 'Fix timeout' }), 'ABC-12/fix-timeout');
  assert.equal(changeId(wf, { ticket: 'A1-7' }), 'A1-7');
});

test('id: without a ticket', () => {
  const wf = loadWorkflow(minimal());
  assert.equal(changeId(wf, { change: 'add-dark-theme' }), 'add-dark-theme');
  assert.equal(branchName(wf, { change: 'add-dark-theme', type: 'feat' }), 'feat/add-dark-theme');
});

test('id: without a ticket or SDD', () => {
  const wf = loadWorkflow(minimal({ sdd: 'none' }));
  assert.equal(changeId(wf, { title: '  Fix: the Timeout!! ' }), 'fix-the-timeout');
  assert.equal(branchName(wf, { title: '  Fix: the Timeout!! ', type: 'fix' }), 'fix/fix-the-timeout');
  assert.equal(slug('a'.repeat(49) + ' b c'), 'a'.repeat(49), 'at most 50 characters, with no dash at the end');
});

test('id: bad ticket or type', () => {
  const withTicket = loadWorkflow(minimal({ ticket: true }));
  for (const ticket of ['12', 'ABC12', 'ABC-', '-12', undefined]) {
    assert.throws(() => changeId(withTicket, { ticket }), (e) => e instanceof WorkflowError && /like ABC-12/.test(e.message));
  }
  assert.throws(() => branchName(loadWorkflow(minimal()), { change: 'x', type: 'feature' }), (e) => e instanceof WorkflowError && /feat, fix/.test(e.message));
  assert.throws(() => changeId(loadWorkflow(minimal()), { change: 'Not Kebab' }), WorkflowError);
  assert.throws(() => changeId(loadWorkflow(minimal({ sdd: 'none' })), { title: '!!!' }), WorkflowError);
  assert.throws(() => changeId(loadWorkflow(minimal({ sdd: 'none' })), { title: {} }), WorkflowError);
  assert.throws(() => branchName(withTicket, { ticket: 'ABC-1', title: '--' }), (e) => e instanceof WorkflowError && /branch/.test(e.message));
});

test('retries: within the limit', () => {
  assert.equal(retryDecision(loadWorkflow(minimal()), 2), 'retry');
  assert.equal(retryDecision(loadWorkflow(minimal({ maxRetries: 0 })), 0), 'retry');
});

test('retries: over the limit', () => {
  assert.equal(retryDecision(loadWorkflow(minimal()), 3), 'ask-person');
  assert.equal(retryDecision(loadWorkflow(minimal({ maxRetries: 0 })), 1), 'ask-person');
});

test('engine fields: defaults', () => {
  const wf = loadWorkflow(minimal());
  assert.equal(wf.baseBranch, 'main');
  assert.equal(wf.profile, 'profile.json');
  assert.deepEqual(wf.paths, {});
  assert.deepEqual(wf.ignore, []);
  assert.deepEqual(wf.scopeIgnore, []);
  assert.deepEqual(wf.versionSensitive, []);
  assert.deepEqual(wf.evidenceScopes, { default: ['**'], agents: {} });
  assert.deepEqual(wf.freeze, { allowed: [], versionOnly: [] });
  assert.equal(wf.hooks, null);
  assert.deepEqual(wf.laneOrder, ['default']);
});

test('profile: value shape', () => {
  const wf = loadWorkflow(minimal({
    baseBranch: { profile: 'git.baseBranch', default: 'develop' },
    protectedBranches: { profile: 'git.protectedBranches', default: ['release'] },
    phases: [agent('draft', { maxMinutes: { profile: 'build.maxMinutes', default: 30 } })],
  }));
  assert.deepEqual(wf.baseBranch, { profile: 'git.baseBranch', default: 'develop' });
  assert.deepEqual(wf.protectedBranches, { profile: 'git.protectedBranches', default: ['main', 'master', 'release'] });
  hasError(errorsOf(minimal({ baseBranch: { profile: '', default: 3 } })), '`baseBranch`', 'dotted path');
  hasError(errorsOf(minimal({ baseBranch: { profile: 'git.base', default: 3 } })), '`baseBranch`', '`default`');
  hasError(errorsOf(minimal({ baseBranch: { profile: 'git.base' } })), '`baseBranch`', 'needs `default`');
  hasError(errorsOf(minimal({ phases: [agent('draft', { maxMinutes: { profile: 'a', default: 0 } })] })), 'phase "draft"', '`maxMinutes`');
});

test('profile: bad file name', () => {
  for (const bad of ['../profile.json', 'conf/profile.json', 'C:profile.json', '']) hasError(errorsOf(minimal({ profile: bad })), '`profile`');
  assert.equal(loadWorkflow(minimal({ profile: 'project.json' })).profile, 'project.json');
});

test('paths: unknown variable', () => {
  const freeze = { versionOnly: ['{config}', '{nope}'] };
  const errors = errorsOf(minimal({ paths: { config: 'conf/app.yaml' }, hooks: 'hooks.mjs', freeze }));
  hasError(errors, '`freeze.versionOnly`', '{nope}');
  assert.ok(!errors.some((m) => m.includes('{config}')));
  hasError(errorsOf(minimal({ phases: [agent('draft', { files: ['docs/{ticket}.md'] })] })), 'phase "draft"', '{ticket}');
  hasError(errorsOf(minimal({ close: { agent: 'archiver', check: { absent: ['openspec/changes/{change_id}'] } } })), '`close.check.absent`', '{change_id}');
  // brace globs aren't variables
  loadWorkflow(minimal({ ignore: ['*.{tmp,bak}'], phases: [agent('draft', { files: ['openspec/changes/{changeId}/proposal.md'] })] }));
  hasError(errorsOf(minimal({ paths: { config: '../outside.yaml' } })), '`paths.config`');
  hasError(errorsOf(minimal({ paths: { changeId: 'x' } })), '`paths`', '"changeId"');
  loadWorkflow(minimal({ paths: { config: { profile: 'paths.config', default: 'conf/app.yaml' } } }));
});

test('ignore lists', () => {
  assert.deepEqual(loadWorkflow(minimal({ ignore: ['*.tmp', '.idea/**'] })).ignore, ['*.tmp', '.idea/**']);
  hasError(errorsOf(minimal({ ignore: [] })), '`ignore`');
  hasError(errorsOf(minimal({ scopeIgnore: [] })), '`scopeIgnore`');
});

test('evidence scopes', () => {
  const wf = loadWorkflow(minimal({ evidenceScopes: { default: ['**'], agents: { dev: ['src/**'] } }, versionSensitive: ['dev'] }));
  assert.deepEqual(wf.evidenceScopes.agents, { dev: ['src/**'] });
  assert.deepEqual(wf.versionSensitive, ['dev']);
  hasError(errorsOf(minimal({ evidenceScopes: { agents: { dev: [] } } })), '`evidenceScopes.agents.dev`');
  hasError(errorsOf(minimal({ evidenceScopes: { other: [] } })), '`evidenceScopes`', '"other"');
  hasError(errorsOf(minimal({ versionSensitive: ['Dev'] })), '`versionSensitive`');
});

test('evidence if', () => {
  const evidenceIf = { changed: { 'dep-audit': ['package.json'] }, profile: { tester: { profile: 'tests.required', default: true } } };
  loadWorkflow(minimal({ phases: [agent('draft', { evidenceIf })] }));
  // a plain value, as the profile's values are once the engine fills them in
  loadWorkflow(minimal({ phases: [agent('draft', { evidenceIf: { profile: { tester: false } } })] }));
  const withoutProfile = { profile: { tester: { path: 'tests.required', default: true } } };
  hasError(errorsOf(minimal({ phases: [agent('draft', { evidenceIf: withoutProfile })] })), 'phase "draft"', '`evidenceIf`', 'profile.tester');
  hasError(errorsOf(minimal({ phases: [agent('draft', { evidenceIf: { changed: { x: [] } } })] })), '`evidenceIf`', 'changed.x');
  hasError(errorsOf(minimal({ phases: [agent('draft', { evidenceIf: {} })] })), '`evidenceIf`');
});

test('freeze: version-only without hooks', () => {
  hasError(errorsOf(minimal({ freeze: { versionOnly: ['package.json'] } })), '`freeze.versionOnly`', '`normalizeVersion`');
  const wf = loadWorkflow(minimal({ freeze: { allowed: ['docs/**'], versionOnly: ['package.json'] }, hooks: 'hooks.mjs' }));
  assert.deepEqual(wf.freeze, { allowed: ['docs/**'], versionOnly: ['package.json'] });
  assert.equal(wf.hooks, 'hooks.mjs');
  hasError(errorsOf(minimal({ freeze: { allowed: [] } })), '`freeze.allowed`');
});

test('freeze: since a gate that doesn\'t freeze', () => {
  const flow = (approve, release) => minimal({ phases: [agent('draft'), approve, release] });
  loadWorkflow(flow(gate('approve', { freezesCode: true }), agent('release', { checkFrozenSince: 'approve' })));
  hasError(errorsOf(flow(gate('approve'), agent('release', { checkFrozenSince: 'approve' }))), 'phase "release"', '`checkFrozenSince`');
  hasError(errorsOf(minimal({ phases: [agent('release', { checkFrozenSince: 'approve' }), gate('approve', { freezesCode: true })] })), 'phase "release"', '`checkFrozenSince`');
  hasError(errorsOf(flow(gate('approve', { freezesCode: true }), agent('release', { checkFrozenSince: 'draft' }))), '`checkFrozenSince`');
});

test('hooks: path outside', () => {
  for (const bad of ['../hooks.mjs', '/abs/hooks.mjs', 'C:\\hooks.mjs', 'lib\\..\\..\\hooks.mjs']) hasError(errorsOf(minimal({ hooks: bad })), '`hooks`');
  assert.equal(loadWorkflow(minimal({ hooks: 'lib/hooks.mjs' })).hooks, 'lib/hooks.mjs');
});

test('lanes: order', () => {
  const lanes = { small: { phases: ['draft'] }, big: {} };
  assert.deepEqual(loadWorkflow(minimal({ lanes })).laneOrder, ['small', 'big']);
  assert.deepEqual(loadWorkflow(minimal({ lanes, laneOrder: ['big', 'small'] })).laneOrder, ['big', 'small']);
  hasError(errorsOf(minimal({ lanes, laneOrder: ['small'] })), '`laneOrder`');
  hasError(errorsOf(minimal({ lanes, laneOrder: ['small', 'big', 'huge'] })), '`laneOrder`');
  hasError(errorsOf(minimal({ lanes, laneOrder: ['small', 'small'] })), '`laneOrder`');
});

test('lanes: signoffs', () => {
  const phases = [agent('draft'), gate('approve'), agent('code')];
  const lanes = (lane) => minimal({ phases, lanes: { quick: { phases: ['draft', 'code'] }, big: lane } });
  const wf = loadWorkflow(lanes({ signoffs: { approve: ['consumers'] }, inputs: { bump: 'major' } }));
  assert.deepEqual(wf.lanes.big.signoffs, { approve: ['consumers'] });
  assert.deepEqual(wf.lanes.big.inputs, { bump: 'major' });
  hasError(errorsOf(lanes({ signoffs: { code: ['consumers'] } })), 'lane "big"', '"code"', 'gate');
  hasError(errorsOf(lanes({ signoffs: { approve: ['Consumers'] } })), 'lane "big"', 'signoffs.approve');
  hasError(errorsOf(minimal({ phases, lanes: { quick: { phases: ['draft', 'code'], signoffs: { approve: ['consumers'] } } } })), 'lane "quick"', '"approve"');
  hasError(errorsOf(lanes({ inputs: { bump: null } })), 'lane "big"', '`inputs`');
});

test('phases: files except lanes', () => {
  const draft = (extra) => agent('draft', { files: ['notes.md'], ...extra });
  const lanes = { audit: {}, change: {} };
  loadWorkflow(minimal({ lanes, phases: [draft({ filesExceptLanes: ['audit'] })] }));
  hasError(errorsOf(minimal({ lanes, phases: [draft({ filesExceptLanes: ['nope'] })] })), 'phase "draft"', '"nope"');
  hasError(errorsOf(minimal({ lanes, phases: [agent('draft', { filesExceptLanes: ['audit'] })] })), 'phase "draft"', 'needs `files`');
});

test('phases: on fail without a return', () => {
  const phases = [agent('code'), agent('audit', { onFail: 'return' })];
  hasError(errorsOf(minimal({ phases })), 'phase "audit"', '`onFail`');
  loadWorkflow(minimal({ phases, returns: { audit: 'code' } }));
  hasError(errorsOf(minimal({ phases: [agent('code'), gate('approve', { onFail: 'stay' })] })), 'phase "approve"', 'onFail');
  hasError(errorsOf(minimal({ phases: [agent('code', { onFail: 'retry' })] })), 'phase "code"', '`onFail`');
  hasError(errorsOf(minimal({ phases: [agent('code', { preCheck: 'all' })] })), 'phase "code"', '`preCheck`');
});

test('close: evidence', () => {
  assert.deepEqual(loadWorkflow(minimal({ close: { agent: 'archiver', evidence: ['archiver'] } })).close.evidence, ['archiver']);
  hasError(errorsOf(minimal({ close: { agent: 'archiver', evidence: [] } })), '`close.evidence`');
});

test('examples load', async () => {
  const dir = join(import.meta.dirname, '..', 'examples');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.workflow.json'));
  assert.deepEqual(files.sort(), ['kittmux.workflow.json', 'minimal.workflow.json']);
  for (const f of files) {
    const wf = loadWorkflow(await readFile(join(dir, f), 'utf8'));
    for (const lane of Object.keys(wf.lanes)) assert.ok(resolve(wf, lane).phases.length > 0, `${f}: lane ${lane}`);
  }
  const kittmux = loadWorkflow(await readFile(join(dir, 'kittmux.workflow.json'), 'utf8'));
  assert.deepEqual(resolve(kittmux, 'fix').returns, { checks: 'code', audit: 'code', 'approve-merge': 'each-task' });
  assert.equal(resolve(kittmux, 'fix').close, null);
  assert.equal(resolve(kittmux, 'change').returns['audit-proposal'], 'propose');
  assert.equal(kittmux.audit.tool, 'agy');
});
