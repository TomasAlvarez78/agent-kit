import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadWorkflow, WorkflowError } from '../lib/workflow.mjs';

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
