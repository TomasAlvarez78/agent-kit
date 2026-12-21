import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadContext } from '../../engine/context.mjs';
import { resolve, WorkflowError } from '../../lib/workflow.mjs';

const workflow = new URL('../fixtures/demo-pack/workflow.json', import.meta.url);
const packFile = JSON.parse(readFileSync(workflow, 'utf8'));

/** A project folder with these files under its state folder (.demo). */
function project(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kit-context-'));
  mkdirSync(join(dir, '.demo'), { recursive: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, '.demo', name), JSON.stringify(content));
  return dir;
}
async function failsWith(promise, ...parts) {
  await assert.rejects(promise, (e) => e instanceof WorkflowError && parts.every((p) => e.message.includes(p)) || assert.fail(e.message));
}

test('pack flow with its defaults', async () => {
  const ctx = await loadContext({ workflow, project: project() });
  assert.equal(ctx.overridden, false);
  assert.equal(ctx.wf.baseBranch, 'develop');
  assert.deepEqual(ctx.wf.protectedBranches, ['main', 'master', 'develop']);
  assert.equal(ctx.wf.phases.find((p) => p.id === 'build').maxMinutes, 20);
  assert.equal(ctx.wf.phases.find((p) => p.id === 'code').evidenceIf.profile.tester, true);
  assert.equal(ctx.expand('{config}', {}), 'conf/app.yaml');
  assert.equal(ctx.expand('openspec/changes/{changeId}/tasks.md', { changeId: 'demo-1-x' }), 'openspec/changes/demo-1-x/tasks.md');
  assert.equal(ctx.normalizeVersion('package.json', '{ "version": "1.0.0" }'), '{ "version": "<version>" }');
});

test('project override', async () => {
  const own = structuredClone(packFile);
  delete own.hooks;
  own.lanes.tiny = { phases: ['code'] };
  own.laneOrder = ['tiny', ...own.laneOrder];
  const ctx = await loadContext({ workflow, project: project({ 'workflow.json': own }) });
  assert.equal(ctx.overridden, true);
  assert.deepEqual(resolve(ctx.wf, 'tiny').phases.map((p) => p.id), ['code']);

  const moved = { ...own, stateDir: '.elsewhere' };
  await failsWith(loadContext({ workflow, project: project({ 'workflow.json': moved }) }), '`stateDir`', '.demo');
  await failsWith(loadContext({ workflow, project: project({ 'workflow.json': { ...own, lanes: 3 } }) }), 'workflow.json', '`lanes`');
  await failsWith(loadContext({ workflow, project: project({ 'workflow.json': [] }) }), 'workflow.json', 'object');
});

test('override and hooks', async () => {
  const own = structuredClone(packFile);
  delete own.hooks;
  const ctx = await loadContext({ workflow, project: project({ 'workflow.json': own }) });
  assert.equal(ctx.wf.hooks, 'hooks.mjs');
  assert.equal(ctx.normalizeVersion('conf/app.yaml', 'version: 2.0.0\n'), 'version: <version>\n');
  await failsWith(loadContext({ workflow, project: project({ 'workflow.json': { ...own, hooks: 'mine.mjs' } }) }), '`hooks`', 'comes from the pack');
});

test('profile values', async () => {
  const profile = { git: { protectedBranches: ['release'], baseBranch: 'trunk' }, build: { maxMinutes: 45 }, tests: { required: false }, paths: { config: 'etc/app.yaml' } };
  const ctx = await loadContext({ workflow, project: project({ 'profile.json': profile }) });
  assert.deepEqual(ctx.wf.protectedBranches, ['main', 'master', 'release']);
  assert.equal(ctx.wf.baseBranch, 'trunk');
  assert.equal(ctx.wf.phases.find((p) => p.id === 'build').maxMinutes, 45);
  assert.equal(ctx.wf.phases.find((p) => p.id === 'code').evidenceIf.profile.tester, false);
  assert.deepEqual(ctx.wf.freeze.versionOnly, ['package.json', '{config}']);
  assert.equal(ctx.expand('{config}'), 'etc/app.yaml');
  assert.deepEqual(ctx.profile, profile);

  const bad = { git: { baseBranch: 42 }, paths: { config: '../outside.yaml' } };
  await failsWith(loadContext({ workflow, project: project({ 'profile.json': bad }) }), 'profile.json', '`baseBranch`');
  await failsWith(loadContext({ workflow, project: project({ 'profile.json': bad }) }), '`paths.config`');
  const smuggled = { git: { protectedBranches: { profile: 'x', default: ['release'] } } };
  await failsWith(loadContext({ workflow, project: project({ 'profile.json': smuggled }) }), '`git.protectedBranches`', 'plain value');
});

test('profile file named by the flow', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-pack-'));
  writeFileSync(join(dir, 'hooks.mjs'), 'export const normalizeVersion = (file, text, profile) => `${profile.mark}:${text}`;\n');
  writeFileSync(join(dir, 'workflow.json'), JSON.stringify({ ...packFile, profile: 'project.json', lanes: { ...packFile.lanes, full: { inputs: { profile: 'kept' } } } }));
  const ctx = await loadContext({ workflow: join(dir, 'workflow.json'), project: project({ 'project.json': { mark: 'p', git: { baseBranch: 'trunk' } } }) });
  assert.equal(ctx.wf.profile, 'project.json');
  assert.equal(ctx.wf.baseBranch, 'trunk');
  assert.deepEqual(ctx.wf.lanes.full.inputs, { profile: 'kept' });
  assert.equal(ctx.normalizeVersion('package.json', 'x'), 'p:x');
  await failsWith(loadContext({ workflow: join(dir, 'workflow.json'), project: project({ 'project.json': [] }) }), 'project.json', 'object');
});

test('hooks without normalizeVersion', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-pack-'));
  writeFileSync(join(dir, 'hooks.mjs'), 'export const other = 1;\n');
  writeFileSync(join(dir, 'workflow.json'), JSON.stringify(packFile));
  await failsWith(loadContext({ workflow: join(dir, 'workflow.json'), project: project() }), 'normalizeVersion');
  // another folder: a module already imported stays cached under its URL
  const broken = mkdtempSync(join(tmpdir(), 'kit-pack-'));
  writeFileSync(join(broken, 'hooks.mjs'), 'export const = ;\n');
  writeFileSync(join(broken, 'workflow.json'), JSON.stringify(packFile));
  await failsWith(loadContext({ workflow: join(broken, 'workflow.json'), project: project() }), 'hooks', "can't be loaded");
});
