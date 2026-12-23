#!/usr/bin/env node
// Creates a workflow pack from template/, with its own copy of the engine:
//   new-pack.mjs <name> [--dir <folder>]     default folder: <name>-agents, next to the kit
// In template/ the name is written __pack__ (in contents and file names), and a leading dot is written dot-.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadWorkflow, WorkflowError } from '../lib/workflow.mjs';

const KIT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = join(KIT, 'template');
const USAGE = 'Usage: new-pack.mjs <name> [--dir <folder>]   (<name> in kebab-case, like "my-pack")';
const refuse = (...lines) => { console.error(lines.join('\n')); process.exit(2); };

let args;
try {
  args = parseArgs({ allowPositionals: true, options: { dir: { type: 'string' } } });
} catch (e) {
  refuse(e.message, USAGE);
}
const [name, ...extra] = args.positionals;
if (!name || extra.length || args.values.dir === '') refuse(USAGE);
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) refuse(`"${name}" can't be a pack's name.`, USAGE);

const named = (text) => text.replaceAll('__pack__', name);
// Names in the template never start with a dot, so one that does was left by the system (.DS_Store)
const files = readdirSync(TEMPLATE, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && !f.name.startsWith('.'))
  .map((f) => join(f.parentPath, f.name))
  .map((from) => ({
    // the dots first: the pack's own name may start with "dot-"
    to: named(relative(TEMPLATE, from).replace(/(^|[\\/])dot-/g, '$1.')),
    text: named(readFileSync(from, 'utf8')),
  }));

// The format may refuse a name that is fine as kebab-case
try {
  loadWorkflow(files.find((f) => f.to.endsWith('workflow.json')).text);
} catch (e) {
  if (!(e instanceof WorkflowError)) throw e;
  refuse(e.message, USAGE);
}

const dir = args.values.dir ? resolve(args.values.dir) : resolve(KIT, '..', `${name}-agents`);
if (existsSync(dir) && !(statSync(dir).isDirectory() && readdirSync(dir).length === 0)) {
  refuse(`${dir} is already in use. Give an empty or new folder with --dir.`);
}

for (const { to, text } of files) {
  mkdirSync(dirname(join(dir, to)), { recursive: true });
  writeFileSync(join(dir, to), text);
}
const sync = spawnSync(process.execPath, [join(dir, 'scripts', 'sync-engine.mjs'), '--kit', KIT], { stdio: 'inherit' });
if (sync.status !== 0) {
  console.error(`The engine couldn't be copied, so the pack is incomplete. Delete ${dir} before trying again.`);
  process.exit(sync.status ?? 1);
}

console.log(`Created the pack "${name}" in ${dir}

Next, in that folder:
  1. git init
  2. npm test
  3. Describe your flow in .claude/skills/${name}-flow/workflow.json
To use it, copy its .claude/ folder into a repository.`);
