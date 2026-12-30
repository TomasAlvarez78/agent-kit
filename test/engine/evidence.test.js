import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRepo } from './helpers.mjs';

const json = (r) => JSON.parse(r.stdout);

test('stamp', (t) => {
  const { dir, evidence } = makeRepo(t);
  const r = evidence('stamp', '--agent', 'writer', '--change', 'demo-1-new-thing');
  assert.equal(r.status, 0, r.stderr);
  const st = json(r);
  assert.deepEqual(st.scopeGlobs, ['src/**', 'package.json', 'conf/app.yaml']);
  assert.equal(st.scope, 'writer');
  assert.equal(st.files, 3);
  assert.match(st.scopeHash, /^[0-9a-f]{16}$/);
  assert.equal(json(evidence('stamp', '--agent', 'someone')).scope, '*');

  // the kit's own CLI, given the flow
  const bin = fileURLToPath(new URL('../../bin/evidence.mjs', import.meta.url));
  const flow = fileURLToPath(new URL('../fixtures/demo-pack/workflow.json', import.meta.url));
  const kit = spawnSync(process.execPath, [bin, '--workflow', flow, 'stamp', '--agent', 'writer', '--project', dir], { encoding: 'utf8' });
  assert.equal(JSON.parse(kit.stdout).scopeHash, st.scopeHash);
  assert.equal(spawnSync(process.execPath, [bin, 'stamp'], { encoding: 'utf8' }).status, 2);
});

test('history', (t) => {
  const { dir, writeEv } = makeRepo(t);
  for (const summary of ['one', 'two', 'three']) writeEv('demo-1-x', 'writer', { summary });
  const runs = join(dir, '.demo/runs/demo-1-x');
  assert.equal(JSON.parse(readFileSync(join(runs, 'writer.json'), 'utf8')).summary, 'three');
  const kept = readdirSync(join(runs, 'history')).filter((f) => f.endsWith('.json')).sort();
  assert.equal(kept.length, 2);
  for (const f of kept) assert.ok(!f.includes(':'), f);
  const summaries = kept.map((f) => JSON.parse(readFileSync(join(runs, 'history', f), 'utf8')).summary).sort();
  assert.deepEqual(summaries, ['one', 'two']);
  assert.equal(readdirSync(join(runs, 'history')).filter((f) => f.endsWith('.md')).length, 2);
});

test('version-sensitive agent', (t) => {
  const { evidence, write, writeEv } = makeRepo(t);
  writeEv('demo-1-x', 'writer');
  writeEv('demo-1-x', 'releaser');
  write('package.json', '{\n  "name": "demo-app",\n  "version": "1.0.1"\n}\n');
  const r = evidence('verify', '--change', 'demo-1-x');
  const rows = json(r).evidences;
  assert.equal(rows.find((e) => e.agent === 'writer').stale, false);
  assert.equal(rows.find((e) => e.agent === 'releaser').stale, true);
  assert.equal(r.status, 1);

  write('package.json', '{\n  "name": "other-app",\n  "version": "1.0.1"\n}\n');
  const writer = json(evidence('verify', '--change', 'demo-1-x')).evidences.find((e) => e.agent === 'writer');
  assert.equal(writer.stale, true);
  assert.deepEqual(writer.changedInScope, ['package.json']);
});

// What verify says of evidence written over PLAN, by an agent with every file in its scope, once `after` replaces it
const TASKS = 'openspec/changes/demo-1-x/tasks.md';
const PLAN = '# Tasks\n\n- [x] 1.1 Add the loader\n- [ ] 1.2 Draw the panel\n- [ ] Update the README\n';
function afterEdit(t, after, file = TASKS) {
  const { evidence, write, writeEv } = makeRepo(t);
  write(file, PLAN);
  writeEv('demo-1-x', 'someone');
  write(file, after);
  return json(evidence('verify', '--change', 'demo-1-x')).evidences[0];
}

test('task marks: ticked and unticked', (t) => {
  assert.equal(afterEdit(t, '# Tasks\n\n- [ ] 1.1 Add the loader\n- [ X ] 1.2 Draw the panel\n- [x] Update the README\n').stale, false);
});

test('task marks: plan changed', (t) => {
  const ticked = PLAN.replace('- [ ] 1.2', '- [x] 1.2');
  for (const after of [
    `${ticked}- [ ] 1.3 Add a filter\n`,
    ticked.replace('- [x] 1.1 Add the loader\n', ''),
    ticked.replace('Draw the panel', 'Draw the panel, without [x] in the title'),
    PLAN.replace('- [ ] 1.2', '- [~] 1.2'),
  ]) {
    const e = afterEdit(t, after);
    assert.equal(e.stale, true, after);
    assert.deepEqual(e.changedInScope, [TASKS]);
  }
});

test('task marks: another file', (t) => {
  const other = 'openspec/changes/demo-2-y/tasks.md';
  const e = afterEdit(t, PLAN.replace('- [ ] 1.2', '- [x] 1.2'), other);
  assert.equal(e.stale, true);
  assert.deepEqual(e.changedInScope, [other]);
});

test('task folders', (t) => {
  const { evidence, write, writeEv } = makeRepo(t);
  writeEv('demo-1-x', 'writer', { task: '1.1' });
  write('src/app.js', 'export const app = 2;\n');
  writeEv('demo-1-x', 'writer', { task: '1.2' });
  const r = evidence('verify', '--change', 'demo-1-x');
  const rows = json(r).evidences;
  assert.deepEqual(rows.map((e) => [e.task, !!e.superseded, e.stale ?? null]), [['1.1', true, null], ['1.2', false, false]]);
  assert.equal(r.status, 0);
  write('src/app.js', 'export const app = 3;\n');
  assert.equal(evidence('verify', '--change', 'demo-1-x').status, 1);
});

test('invalid evidence and usage', (t) => {
  const { evidence, writeEv } = makeRepo(t);
  assert.throws(() => writeEv('demo-1-x', 'writer', { status: 'maybe' }));
  const r = evidence('write', '--change', 'demo-1-x');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /write needs --change --agent --file/);
  assert.equal(evidence('verify', '--change', 'nothing').status, 2);
});
