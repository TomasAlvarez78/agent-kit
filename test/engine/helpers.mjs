// A throwaway git repository for the made-up pack, and ways to run its CLIs on it. No AI tool is ever run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pack = (name) => fileURLToPath(new URL(`../fixtures/demo-pack/${name}`, import.meta.url));

/** The made-up pack's flow, to change in a test and give as a project's own flow. */
export const packFlow = () => {
  const flow = JSON.parse(readFileSync(pack('workflow.json'), 'utf8'));
  delete flow.hooks;
  return flow;
};

// `flow` is written as the project's own workflow.json; both it and the profile are committed with the rest
export function makeRepo(t, { profile = { git: { baseBranch: 'develop' } }, branch = 'DEMO-1/new-thing', flow } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kit-repo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (cmd, args) => spawnSync(cmd, args, { cwd: dir, encoding: 'utf8' });
  const write = (file, text) => { mkdirSync(join(dir, file, '..'), { recursive: true }); writeFileSync(join(dir, file), text); };
  run('git', ['init', '-q', '-b', 'develop']);
  run('git', ['config', 'user.email', 'test@example.com']);
  run('git', ['config', 'user.name', 'Test User']);
  run('git', ['config', 'commit.gpgsign', 'false']);
  write('package.json', '{\n  "name": "demo-app",\n  "version": "1.0.0"\n}\n');
  write('conf/app.yaml', 'name: demo-app\nversion: 1.0.0\n');
  write('src/app.js', 'export const app = 1;\n');
  write('README.md', '# Demo\n');
  write('.demo/profile.json', JSON.stringify(profile, null, 2));
  if (flow) write('.demo/workflow.json', JSON.stringify(flow, null, 2));
  run('git', ['add', '-A']);
  run('git', ['commit', '-q', '-m', 'chore: init']);
  if (branch) run('git', ['switch', '-q', '-c', branch]);

  const node = (cli, args) => run(process.execPath, [pack(cli), ...args, '--project', dir]);
  const evidence = (...args) => node('evidence.mjs', args);
  const gov = (...args) => node('govern.mjs', [...args, '--json']);
  const record = (id) => JSON.parse(readFileSync(join(dir, '.demo/governance', `${id}.json`), 'utf8'));
  // The report is written outside the repository, so it never counts as a changed file
  const writeEv = (change, agent, { status = 'pass', summary = `ok ${agent}`, findings = [], task } = {}) => {
    const report = join(mkdtempSync(join(tmpdir(), 'kit-report-')), 'report.json');
    writeFileSync(report, JSON.stringify({ status, summary, findings }));
    const r = evidence('write', '--change', change, '--agent', agent, '--file', report, ...(task ? ['--task', task] : []));
    rmSync(join(report, '..'), { recursive: true, force: true });
    assert.equal(r.status, 0, `evidence write ${agent} failed: ${r.stderr}`);
  };
  return { dir, run, write, node, evidence, gov, record, writeEv };
}
