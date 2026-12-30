// new-pack and the pack it creates. Packs and clones of the kit go in temporary folders; no AI tool is ever run.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadWorkflow } from '../lib/workflow.mjs';

delete process.env.AGENT_KIT; // the packs must find the kit by themselves
const KIT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = mkdtempSync(join(tmpdir(), 'kit-pack-'));
after(() => rmSync(ROOT, { recursive: true, force: true }));
const temp = () => mkdtempSync(join(ROOT, 't-'));

const run = (cmd, args, cwd = ROOT) => spawnSync(cmd, args, { cwd, encoding: 'utf8' });
const node = (args, cwd) => run(process.execPath, args, cwd);
const newPack = (args, { kit = KIT } = {}) => node([join(kit, 'bin', 'new-pack.mjs'), ...args]);
const ok = (r) => { assert.equal(r.status, 0, r.stderr + r.stdout); return r; };
const git = (cwd, ...args) =>
  ok(run('git', ['-c', 'user.name=Test User', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], cwd)).stdout.trim();
// not from the folder, where git may have changed the line endings
const committed = (kit, path) => ok(run('git', ['show', `HEAD:${path}`], kit)).stdout;
const read = (...path) => readFileSync(join(...path), 'utf8');
const filesOf = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
const skillOf = (dir, name = 'demo') => join(dir, '.claude', 'skills', `${name}-flow`);

/** A clone of the kit in a folder of its own, with the working copy's bin/ and template/, which may not be committed. */
function cloneKit() {
  const kit = join(temp(), 'agent-kit');
  git(ROOT, 'clone', '-q', KIT, kit);
  for (const folder of ['bin', 'template']) {
    rmSync(join(kit, folder), { recursive: true, force: true });
    cpSync(join(KIT, folder), join(kit, folder), { recursive: true });
  }
  return kit;
}

// One pack for the tests that only read it
let shared;
function demoPack() {
  if (!shared) {
    const dir = join(temp(), 'demo');
    ok(newPack(['demo', '--dir', dir]));
    shared = dir;
  }
  return shared;
}

test('create: new pack', () => {
  const dir = demoPack();
  const flow = loadWorkflow(read(skillOf(dir), 'workflow.json'));
  assert.equal(flow.name, 'demo');
  assert.equal(flow.stateDir, '.agents/demo');
  assert.match(read(skillOf(dir), 'SKILL.md'), /^---\nname: demo-flow\n/);
  assert.deepEqual(readdirSync(join(dir, '.claude', 'skills')), ['demo-flow']);
  const agents = readdirSync(join(dir, '.claude', 'agents')).sort();
  assert.deepEqual(agents, ['demo-finisher.md', 'demo-writer.md']);
  for (const f of agents) assert.ok(read(dir, '.claude', 'agents', f).startsWith(`---\nname: ${f.slice(0, -3)}\n`), f);
});

test('create: default folder', () => {
  const kit = cloneKit();
  const r = ok(newPack(['demo'], { kit }));
  const dir = join(kit, '..', 'demo-agents');
  assert.equal(JSON.parse(read(skillOf(dir), 'workflow.json')).name, 'demo');
  assert.ok(existsSync(join(dir, '.gitignore')) && existsSync(join(dir, '.gitattributes')));
  assert.ok(!existsSync(join(dir, '.git')), 'new-pack must not run git init');
  assert.match(r.stdout, /git init[\s\S]*npm test/);
  for (const f of filesOf(dir)) assert.ok(!(f + readFileSync(f, 'utf8')).includes('__pack__'), `placeholder left in ${f}`);
});

test('create: name that starts with dot-, in an empty folder', () => {
  const dir = temp();
  ok(newPack(['dot-net', '--dir', dir]));
  assert.deepEqual(readdirSync(join(dir, '.claude', 'skills')), ['dot-net-flow']);
  for (const f of ['govern.mjs', 'engine', 'lib']) assert.ok(existsSync(join(skillOf(dir, 'dot-net'), f)), `no ${f}`);
});

test('create: kit without git', () => {
  const kit = temp();
  for (const folder of ['bin', 'template', 'lib', 'engine']) cpSync(join(KIT, folder), join(kit, folder), { recursive: true });
  const dir = join(temp(), 'demo');
  const r = newPack(['demo', '--dir', dir], { kit });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /git rev-parse failed/);
  assert.ok(r.stderr.includes(`Delete ${dir}`), r.stderr);
});

test('refuse: folder in use', () => {
  const dir = temp();
  writeFileSync(join(dir, 'mine.txt'), 'mine\n');
  for (const taken of [dir, join(dir, 'mine.txt')]) {
    const r = newPack(['demo', '--dir', taken]);
    assert.equal(r.status, 2);
    assert.ok(r.stderr.includes(taken), r.stderr);
    assert.deepEqual(readdirSync(dir), ['mine.txt']);
    assert.equal(read(dir, 'mine.txt'), 'mine\n');
  }
});

test('refuse: bad name', () => {
  const dir = join(temp(), 'pack');
  for (const args of [[], ['Demo Pack'], ['../demo'], ['demo', 'other'], ['demo', '--force']]) {
    const r = newPack([...args, '--dir', dir]);
    assert.equal(r.status, 2, `accepted ${args}`);
    assert.match(r.stderr, /Usage: new-pack\.mjs <name>/);
    assert.ok(!existsSync(dir));
  }
});

test('refuse: reserved name', () => {
  const dir = join(temp(), 'pack');
  const r = newPack(['skills', '--dir', dir]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /"skills" is reserved/);
  assert.ok(!existsSync(dir));
});

test('install: copied into a repository', () => {
  const repo = temp();
  cpSync(join(demoPack(), '.claude'), join(repo, '.claude'), { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'chore: init');
  git(repo, 'switch', '-q', '-c', 'feat/first-change');

  const command = (name, ...args) => ok(node([join(skillOf(repo), `${name}.mjs`), ...args], repo)).stdout;
  const govern = (...args) => JSON.parse(command('govern', ...args, '--json'));
  // with the command and the report file that the agent's own instructions give
  const evidence = (agent) => {
    const args = read(repo, '.claude', 'agents', `${agent}.md`).match(/evidence\.mjs (write .*)/)[1].replaceAll('<changeId>', 'first-change').split(' ');
    const report = join(repo, args[args.indexOf('--file') + 1]);
    mkdirSync(dirname(report), { recursive: true });
    writeFileSync(report, JSON.stringify({ status: 'pass', summary: 'Done', findings: [] }));
    command('evidence', ...args);
  };

  govern('start', '--change', 'first-change', '--lane', 'default');
  assert.equal(govern('next').agent, 'demo-writer');
  evidence('demo-writer');
  assert.equal(govern('complete', 'draft').nextPhase, 'approve');
  govern('approve', 'approve', '--by', 'alice');
  assert.equal(govern('next').agent, 'demo-finisher');
  evidence('demo-finisher');
  govern('complete', 'finish');
  // .agents/ isn't ignored here: a report must not make another agent's evidence out of date
  assert.ok(JSON.parse(command('evidence', 'verify', '--change', 'first-change')).ok);
  govern('close');
  assert.equal(govern('status', '--change', 'first-change').status, 'closed');
  assert.match(command('board', '--terminal', '--once'), /first-change/);
  assert.ok(existsSync(join(repo, '.agents', 'demo', 'governance', 'first-change.json')));
});

/** Runs a pack's own tests. Without NODE_TEST_CONTEXT, or node would report them to this run and hide a failure. */
function packTests(dir, { env = {}, file = 'test/**/*.test.js' } = {}) {
  const { NODE_TEST_CONTEXT, FORCE_COLOR, ...own } = process.env;
  const r = spawnSync(process.execPath, ['--test', file], { cwd: dir, encoding: 'utf8', env: { ...own, AGENT_KIT: KIT, ...env } });
  const count = (what) => Number(r.stdout.match(new RegExp(`^. ${what} (\\d+)$`, 'm'))?.[1]);
  return { status: r.status, out: r.stdout + r.stderr, passed: count('pass'), failed: count('fail'), skipped: count('skipped') };
}
function packCopy() {
  const dir = join(temp(), 'demo');
  cpSync(demoPack(), dir, { recursive: true });
  return dir;
}

test('pack tests: pass as created', () => {
  // every node process of the pack's tests writes down the programs it starts
  const dir = temp();
  const log = join(dir, 'started.txt');
  const spy = join(dir, 'spy.mjs');
  writeFileSync(spy, `import cp from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync']) {
  const start = cp[name];
  cp[name] = (command, ...rest) => { appendFileSync(${JSON.stringify(log)}, command + '\\n'); return start(command, ...rest); };
}
syncBuiltinESMExports();
`);
  const r = packTests(demoPack(), { env: { NODE_OPTIONS: `--import=${pathToFileURL(spy).href}` } });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual([r.passed, r.failed, r.skipped], [4, 0, 0], r.out);
  assert.match(r.out, /lane default: from start to close, without a ticket/);
  assert.match(r.out, /lane default: from start to close, with a ticket/);
  const started = new Set(read(log).trim().split('\n'));
  assert.deepEqual([...started].sort(), [process.execPath, 'git'].sort(), 'only git and node may run, never an AI tool');
});

test('pack tests: agent without its file', () => {
  const dir = packCopy();
  rmSync(join(dir, '.claude', 'agents', 'demo-writer.md'));
  const r = packTests(dir);
  assert.equal(r.status, 1);
  assert.equal(r.failed, 1, r.out);
  assert.match(r.out, /agents without a file in \.claude\/agents\/: demo-writer\n/);
});

test('pack tests: another flow, with an auditor that is a CLI', () => {
  const dir = packCopy();
  const file = join(skillOf(dir), 'workflow.json');
  writeFileSync(file, JSON.stringify({
    version: 1, name: 'demo', auditor: 'agy', unit: 'task', baseBranch: 'develop', language: 'es',
    phases: [
      { id: 'propose', name: 'Propose', type: 'agent', agent: 'demo-writer', files: ['openspec/changes/{changeId}/tasks.md'] },
      { id: 'agree', name: 'Agree', type: 'gate', summaryOf: ['propose'], freezesCode: false },
      { id: 'each', name: 'Each task', type: 'per-task', phases: [
        { id: 'code', name: 'Code', type: 'agent', agent: 'demo-writer', steps: ['demo-writer', 'demo-finisher'], evidence: ['demo-writer', 'demo-finisher'] },
        { id: 'audit', name: 'Audit', type: 'agent', agent: '{auditor}', evidence: ['{auditor}'], preCheck: 'evidence-verify' }] },
      { id: 'merge', name: 'Merge', type: 'gate', summaryOf: ['each'] }],
    returns: { agree: 'propose', audit: 'code', merge: 'each' },
    lanes: { fix: { phases: ['each', 'merge'] }, full: { signoffs: { merge: ['security'] } } },
    close: { agent: 'demo-finisher', mode: 'archive', evidence: ['demo-archive'], exceptLanes: ['fix'] },
  }));
  const r = packTests(dir, { file: 'test/pack.test.js' });
  assert.equal(r.status, 0, r.out);
  assert.equal(r.passed, 5, r.out);
});

/** A part of the skill, from its heading to the next one of any level. */
function section(skill, heading) {
  const lines = skill.split('\n');
  const from = lines.findIndex((l) => l.replace(/^#+ /, '') === heading && l.startsWith('#'));
  assert.ok(from >= 0, `the skill has no "${heading}"`);
  const to = lines.findIndex((l, i) => i > from && /^#+ /.test(l));
  return lines.slice(from, to < 0 ? undefined : to).join('\n');
}

test('skill: covers every answer of next', () => {
  const skill = read(skillOf(demoPack()), 'SKILL.md');
  const has = (heading, ...parts) => { for (const p of parts) assert.ok(section(skill, heading).includes(p), `"${heading}" doesn't cover ${p}`); };
  has('Loop', '`agent`', '`check`', '`human-gate`', '`commands`', '`closed`', '`govern.mjs close`', '`askPerson`', '`message`');
  has('Agent phase', '`preCheck`', '`agent`', '`steps`', '`mode`', '`inputs`', '`task`', '`requiredEvidence`', '`then`', '`missing`', '`returnedTo`');
  has('Gate', '`summary`', '`signoffs`', '`testExceptions`', '`approve <phase>', '`reject <phase>');
  has('Close', '`agent`', '`mode`', '`inputs`', '`evidence`', '`close`');
});

test('skill: only a person approves', () => {
  const gate = section(read(skillOf(demoPack()), 'SKILL.md'), 'Gate');
  assert.match(gate, /Wait for an explicit answer/);
  assert.match(gate, /name of the person who decided/);
  assert.match(gate, /approve <phase> --by <name>/);
});

test('skill: fixed rules', () => {
  const dir = demoPack();
  const agents = join(dir, '.claude', 'agents');
  const files = [join(skillOf(dir), 'SKILL.md'), ...readdirSync(agents).map((f) => join(agents, f))];
  assert.equal(files.length, 3);
  for (const f of files) {
    const rules = section(read(f), 'Fixed rules');
    for (const rule of ['Only a person approves a gate, by name.', 'No push, `--force` or `reset --hard`.', 'No commits on protected branches.',
      'Evidence is never deleted.']) assert.ok(rules.includes(rule), `${f} lacks "${rule}"`);
  }
});

test('copy: update', () => {
  const kit = cloneKit();
  writeFileSync(join(kit, 'lib', 'old.mjs'), 'export {};\n');
  git(kit, 'add', 'lib');
  git(kit, 'commit', '-q', '-m', 'feat: old file');
  ok(newPack(['demo'], { kit }));
  const dir = join(kit, '..', 'demo-agents');
  assert.ok(existsSync(join(skillOf(dir), 'lib', 'old.mjs')));

  rmSync(join(kit, 'lib', 'old.mjs'));
  mkdirSync(join(kit, 'engine', 'deep'));
  writeFileSync(join(kit, 'engine', 'deep', 'new.mjs'), 'export const fresh = 1;\n');
  git(kit, 'add', 'lib', 'engine');
  git(kit, 'commit', '-q', '-m', 'feat: new file');
  const commit = git(kit, 'rev-parse', 'HEAD');
  // no --kit: the kit is next to the pack
  ok(node([join('scripts', 'sync-engine.mjs')], dir));

  const expected = git(kit, 'ls-files', 'engine', 'lib').split('\n').sort();
  const copied = ['engine', 'lib'].flatMap((f) => filesOf(join(skillOf(dir), f)));
  assert.equal(copied.length, expected.length);
  for (const path of expected) {
    const [first, ...rest] = read(skillOf(dir), path).split('\n');
    assert.ok(first.startsWith(`// agent-kit ${commit} ${path} `), first);
    assert.equal(rest.join('\n'), committed(kit, path));
  }
});

test('copy: uncommitted changes in the kit', () => {
  const kit = cloneKit();
  appendFileSync(join(kit, 'engine', 'stamp.mjs'), '// not committed\n');
  const r = ok(newPack(['demo'], { kit }));
  assert.match(r.stderr, /uncommitted changes/);
  const copy = read(skillOf(join(kit, '..', 'demo-agents')), 'engine', 'stamp.mjs');
  assert.ok(!copy.includes('// not committed'));
  assert.equal(copy.slice(copy.indexOf('\n') + 1), committed(kit, 'engine/stamp.mjs'));
});

test('copy: changed by hand', () => {
  const change = {
    'engine/stamp.mjs': (skill) => appendFileSync(join(skill, 'engine', 'stamp.mjs'), '// mine\n'),
    'lib/mine.mjs': (skill) => cpSync(join(skill, 'lib', 'tasks.mjs'), join(skill, 'lib', 'mine.mjs')),
    'lib/tasks.mjs': (skill) => rmSync(join(skill, 'lib', 'tasks.mjs')),
  };
  for (const [path, edit] of Object.entries(change)) {
    const dir = packCopy();
    edit(skillOf(dir));
    const r = packTests(dir, { file: 'test/engine-copy.test.js' });
    assert.equal(r.status, 1, `${path}\n${r.out}`);
    assert.match(r.out, new RegExp(`(${path} was changed by hand|(added|removed): ${path})`));
  }
});

test('copy: kit not found', () => {
  const nowhere = join(temp(), 'no-kit');
  const r = packTests(demoPack(), { env: { AGENT_KIT: nowhere } });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual([r.passed, r.failed, r.skipped], [3, 0, 1], r.out);
  assert.ok(r.out.includes(nowhere), r.out);
});

const LICENSE = 'agent-kit-LICENSE.txt';

test('license: new pack', () => {
  const dir = demoPack();
  assert.equal(read(skillOf(dir), LICENSE), committed(KIT, 'LICENSE'));
  assert.deepEqual(filesOf(dir).filter((f) => /licen[sc]e/i.test(basename(f))), [join(skillOf(dir), LICENSE)]);
});

test('license: updated with the engine', () => {
  const kit = cloneKit();
  ok(newPack(['demo'], { kit }));
  const dir = join(kit, '..', 'demo-agents');
  appendFileSync(join(kit, 'LICENSE'), 'One more line\n');
  // like the engine, it comes from the commit and not from the folder
  assert.match(ok(node([join('scripts', 'sync-engine.mjs')], dir)).stderr, /uncommitted changes/);
  assert.ok(!read(skillOf(dir), LICENSE).includes('One more line'));
  git(kit, 'commit', '-q', '-am', 'docs: change the license');
  ok(node([join('scripts', 'sync-engine.mjs')], dir));
  assert.equal(read(skillOf(dir), LICENSE), committed(kit, 'LICENSE'));
  assert.match(read(skillOf(dir), LICENSE), /One more line/);
});

test('license: missing or changed', () => {
  for (const edit of [(file) => rmSync(file), (file) => appendFileSync(file, 'mine\n')]) {
    const dir = packCopy();
    edit(join(skillOf(dir), LICENSE));
    const r = packTests(dir, { file: 'test/engine-copy.test.js' });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /agent-kit-LICENSE\.txt (is missing|was changed by hand)/);
  }
});

test('license: kit without one', () => {
  const kit = cloneKit();
  ok(newPack(['demo'], { kit }));
  const dir = join(kit, '..', 'demo-agents');
  const files = () => Object.fromEntries(filesOf(dir).map((f) => [f, readFileSync(f, 'utf8')]));
  const before = files();
  git(kit, 'rm', '-q', 'LICENSE');
  git(kit, 'commit', '-q', '-m', 'docs: no license');
  const r = node([join('scripts', 'sync-engine.mjs')], dir);
  assert.equal(r.status, 2, r.stdout);
  assert.match(r.stderr, /LICENSE/);
  assert.deepEqual(files(), before);
});
