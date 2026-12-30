# agent-kit

agent-kit runs a software change through a fixed sequence of phases: agents do the work, scripts run the checks, and
a person approves at each gate. A small engine drives every flow, and each kind of project gets a **pack** that
describes its own flow in a `workflow.json` file.

`AGENTS.md` has the rules for working on the kit, and the fixed rules that every flow keeps.

## How it works

![The cycle that repeats for every phase: the engine says what comes next, an agent works or a person decides, and the engine moves the change on or back](docs/img/how-it-works.svg)

A pack sets the phases, the lanes and the agents. This is the flow of a made-up pack called `acme`, from start to close:

![Example flow of ten steps in three stages: understand and agree, build and check, and release and close, with a person deciding at steps 3, 8 and 10](docs/img/example-flow.svg)

And this is who does what in it:

![Example roles: a person, the orchestrator, the engine, and the agents acme-planner, acme-developer, acme-tester, acme-quality, acme-reviewer and acme-releaser](docs/img/example-roles.svg)

Each picture is drawn from the `.json` file next to it, with
[svg-flow-studio](https://github.com/TomasAlvarez78/svg-flow-studio).

## The workflow file

A pack's `workflow.json` names the important choices of its flow, and lists its phases:

```json
{
  "version": 1,
  "name": "example",
  "phases": [
    { "id": "draft", "name": "Draft", "type": "agent", "agent": "writer" },
    { "id": "approve", "name": "Approve the draft", "type": "gate", "summaryOf": ["draft"] },
    { "id": "finish", "name": "Finish", "type": "agent", "agent": "finisher" }
  ],
  "returns": { "approve": "draft" }
}
```

| Variable | Default | What it changes |
|---|---|---|
| `ticket` | `false` | The change id is a ticket (`ABC-12`), and the branch is `ABC-12/<slug>`. Otherwise the branch is `<type>/<slug>`, from the change name or the title |
| `sdd` | `"openspec"` | `"none"` drops the phases marked `when: { "sdd": "openspec" }` |
| `tests` | `"after"` | `"first"`: a failing test is written before the code |
| `unit` | `"change"` | `"task"`: the `per-task` phase repeats for each task of `tasks.md` |
| `auditor` | `"none"` | Who runs the phases whose agent is `{auditor}`. `"agy"` always runs read-only |
| `checks` | `[]` | Commands that decide by themselves, run by `check` phases |
| `maxRetries` | `2` | Retries allowed: after more KO in a row than this, a person is asked |
| `isolation` | `"worktree"` | Where the work happens: `"worktree"` or `"branch"` |
| `stateDir` | `.agents/<name>` | Where records and evidence go, inside the repository |
| `language` | `"es"` | Language of what the agents write |
| `targets` | `["claude"]` | CLIs to generate agents and skills for |

Phases are of type `agent`, `gate` (decided by a person), `check` (a command) or `per-task` (a group of phases). Lanes
pick which phases run, `returns` says where a rejection goes back to, and `close` says who closes a change and how it is
checked. The full contract is the [workflow-format spec](openspec/specs/workflow-format/spec.md), and
`examples/` has a minimal flow and kittmux's.

## Using the loader

```js
import { readFile } from 'node:fs/promises';
import { loadWorkflow, resolve } from './lib/workflow.mjs';

const wf = loadWorkflow(await readFile('examples/kittmux.workflow.json', 'utf8'));
console.log(resolve(wf, 'fix').phases.map((p) => p.id)); // [ 'each-task', 'approve-merge' ]
```

`loadWorkflow` throws a `WorkflowError` whose `errors` list every mistake in the file. `lib/tasks.mjs` reads a
change's `tasks.md`, with each task's test exception.

## The engine

`engine/` runs a flow in a project's git repository, with three commands:

- `govern.mjs`, the state machine: `start`, `status`, `next`, `complete`, `approve`, `reject`, `lane`, `except`,
  `scope`, `close` and `audit`. `next` says who runs next, with what inputs and what evidence to leave; `complete`
  checks that evidence before the change moves on; only a person, by name, decides a gate.
- `evidence.mjs`: `stamp`, `write` and `verify` the reports that agents leave. Each report is stamped with the files
  its agent's work depends on (`evidenceScopes`), so a later change to those files makes it out of date.
- `board.mjs`: where each change is. A web page (`--port`, `--open`), the terminal (`--terminal`, and `--once` to
  print it once) or one HTML file (`--html <file>`). It only reads.

Everything is kept in the repository, under the flow's `stateDir`: records in `governance/<id>.json` and evidence in
`runs/<change>/`. The engine's messages follow the flow's `language` (`es` or `en`).

`bin/` has each command for any flow, given with `--workflow`. In a git repository, on a branch named after the
change, with `KIT` set to the kit's folder:

```sh
W="$KIT/examples/minimal.workflow.json"
node "$KIT/bin/govern.mjs" --workflow "$W" start --title "First draft" --lane default
node "$KIT/bin/govern.mjs" --workflow "$W" next
echo '{ "status": "pass", "summary": "Wrote the draft", "findings": [] }' > ../report.json
node "$KIT/bin/evidence.mjs" --workflow "$W" write --change first-draft --agent writer --file ../report.json
node "$KIT/bin/govern.mjs" --workflow "$W" complete draft
node "$KIT/bin/govern.mjs" --workflow "$W" approve approve --by alice
node "$KIT/bin/board.mjs" --workflow "$W" --terminal --once
```

A flow without `lanes` has one lane, `default`.

## A pack's commands

A pack ships each command as a thin file next to its `workflow.json`, so whoever uses it never passes `--workflow`:

```js
// govern.mjs in the pack
import { run } from './engine/govern.mjs';

await run(process.argv.slice(2), { workflow: new URL('./workflow.json', import.meta.url) });
```

`test/fixtures/demo-pack/` is a made-up pack built this way, which the engine's tests use. A pack may also have a
`hooks.mjs` (named by `hooks` in its flow) that exports `normalizeVersion(file, text, profile)`, which hides the version line of
a file so that a version bump alone doesn't make evidence out of date, and a project may replace the pack's flow with
its own `<stateDir>/workflow.json`.

## Creating a pack

```sh
node bin/new-pack.mjs demo
cd ../demo-agents
git init
npm test
```

This creates a pack called `demo` in `demo-agents`, next to the kit, or in the folder given with `--dir <folder>`. It
never writes into a folder that has something in it. The pack works as created: a three-phase flow (agent, gate, agent),
its two agents, the skill that runs the flow, and tests that take a change through it.

- **Change it:** edit its `workflow.json`, agents and skill. Its tests follow the flow, and its own `README.md` explains
  the rest.
- **Install it:** copy its `.claude/` folder into a repository. Nothing else is needed there, not even the kit.
- **Update its engine:** commit in the kit, then run `node scripts/sync-engine.mjs` and `npm test` in the pack.

A pack is installed into other repositories, so it can't depend on the kit's folder: it keeps a copy of `engine/` and
`lib/`. Each copied file names the kit's commit in its first line, and a test of the pack fails when the copy differs
from what that commit had. The rest of the pack is its author's to change, and later changes to the template don't reach it.

`template/` is what `new-pack` copies. The pack's name is written `__pack__` there, and a leading dot `dot-`, so that
nothing in it acts on the kit itself.

## Tests

Node 24, no dependencies:

```sh
npm test
```

## License

Copyright 2026 Tomas Alvarez. agent-kit is under the [Apache License 2.0](LICENSE): anyone can use, change and share it,
also in commercial work, keeping the license and the notices, and marking the files they changed.

- **Packs:** a pack's copy of the engine, and the files that come from `template/`, stay under this license. Each new pack
  has it in `agent-kit-LICENSE.txt`, inside `.claude/`. What you write is yours, under the license you choose.
- **Third parties:** the OpenSpec skills in `.agents/skills/openspec*` are by Fission AI, under the
  [MIT license](licenses/openspec-MIT.txt).
