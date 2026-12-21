# agent-kit

agent-kit runs a software change through a fixed sequence of phases: agents do the work, scripts run the checks, and
a person approves at each gate. A small engine drives every flow, and each kind of project gets a **pack** that
describes its own flow in a `workflow.json` file.

`AGENTS.md` has the rules for working on the kit, and the fixed rules that every flow keeps.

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
checked. The full contract is the [workflow-format spec](openspec/specs/workflow-format/spec.md) (until the change is
archived, [here](openspec/changes/define-workflow-format/specs/workflow-format/spec.md)), and `examples/` has a
minimal flow and kittmux's.

## Using the loader

```js
import { readFile } from 'node:fs/promises';
import { loadWorkflow, resolve } from './lib/workflow.mjs';

const wf = loadWorkflow(await readFile('examples/kittmux.workflow.json', 'utf8'));
console.log(resolve(wf, 'fix').phases.map((p) => p.id)); // [ 'each-task', 'approve-merge' ]
```

`loadWorkflow` throws a `WorkflowError` whose `errors` list every mistake in the file. `lib/tasks.mjs` reads a
change's `tasks.md`, with each task's test exception.

## Tests

Node 24, no dependencies:

```sh
npm test
```
