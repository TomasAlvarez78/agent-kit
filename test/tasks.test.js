import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadWorkflow, WorkflowError } from '../lib/workflow.mjs';
import { readTasks } from '../lib/tasks.mjs';

const wf = loadWorkflow({ version: 1, name: 'demo', tests: 'first', phases: [{ id: 'code', name: 'Code', type: 'agent', agent: 'dev' }] });
const one = (line) => readTasks(`# Tasks\n\n## 1. Group\n\n${line}\n`, wf)[0];

test('exception with a reason', () => {
  assert.deepEqual(one('- [ ] 2.1 Move helpers (test: none — refactor, no behaviour change)'), {
    id: '2.1', text: 'Move helpers', done: false, test: 'none', reason: 'refactor, no behaviour change',
  });
});

test('other separators', () => {
  for (const sep of [' -', ':']) {
    const task = one(`- [ ] 3.2 Draw the panel (test: after${sep} hard to check on screen)`);
    assert.equal(task.test, 'after');
    assert.equal(task.reason, 'hard to check on screen');
    assert.equal(task.text, 'Draw the panel');
  }
});

test('task without an exception', () => {
  assert.deepEqual(one('- [x] 1.1 Add the loader'), { id: '1.1', text: 'Add the loader', done: true, test: 'first', reason: null });
  assert.equal(one('- [ X ] 1.2 Spaced box').done, true);
  assert.equal(one('- [~] 1.3 Half done').done, false);
});

test('exception without a reason', () => {
  const md = '- [ ] 1.1 Fine\n- [ ] 1.2 Tidy up (test: none)\n- [ ] 1.3 Also (test: after — )\r\n';
  assert.throws(() => readTasks(md, wf), (e) => e instanceof WorkflowError && e.errors.length === 2 && /task 1\.2/.test(e.errors[0]) && /task 1\.3/.test(e.errors[1]));
});

test('a misspelled exception is an error', () => {
  for (const bad of ['(test: maybe — reason)', '(test: after no separator)', '(Test : none)']) {
    assert.throws(() => readTasks(`- [ ] 4.1 Something ${bad}`, wf), (e) => e instanceof WorkflowError && /task 4\.1/.test(e.message));
  }
});

test("without an exception, the task follows the flow's tests", () => {
  const after = loadWorkflow({ version: 1, name: 'demo', phases: [{ id: 'code', name: 'Code', type: 'agent', agent: 'dev' }] });
  assert.equal(readTasks('-  [ ] 1.1 Plain task', after)[0].test, 'after');
});

test('lines that are not tasks are skipped', () => {
  const md = '# Tasks\n\nSome text.\n- a plain bullet\n- [ ] 1.1 First\n## Workflow follow-up\n- Archive later.\n';
  assert.deepEqual(readTasks(md, wf).map((t) => t.id), ['1.1']);
});
