// new-pack and the pack it creates. Packs and clones of the kit go in temporary folders; no AI tool is ever run.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
