# Design

## Context

See proposal.md - Why. An engine already runs one pack in production. It is a set of Node scripts with no
dependencies: a state machine that keeps a JSON record per change, evidence files stamped with hashes of the files in
each agent's scope, and a board that only reads. This change moves that engine into the kit almost line by line, and
replaces every pack-specific constant with a field of `workflow.json` (see the `workflow-format` delta). The one
existing pack must behave the same, and its tests must pass unchanged.

## Goals / Non-Goals

**Goals:**
- One engine for every pack. The engine's code names no pack, folder or build tool.
- The existing pack's commands, arguments, output keys, exit codes and messages stay as they are.
- New behaviour (per-task phases, retry limit, evidence history) works for every pack.

**Non-Goals:**
- Redesigning the flow, the board's look, or the evidence format.
- Running agents. The engine says who runs next; the orchestrator (a skill of each pack) runs them.

## Decisions

### Modules, and a thin CLI per pack

```
engine/context.mjs   loads the flow, the project override, the profile, the hooks and the path variables
engine/govern.mjs    run(argv, { workflow }): the state machine commands
engine/stamp.mjs     scopes, hashes, freshness (from the existing stamp library)
engine/evidence.mjs  run(argv, { workflow }): stamp, write, verify
engine/board.mjs     run(argv, { workflow }): web, terminal, HTML snapshot
engine/messages.mjs  every text the engine shows, in es and en
bin/govern.mjs, bin/evidence.mjs, bin/board.mjs   the kit's CLIs: --workflow <file>
```

A pack ships its own two-line CLIs where its skills expect them:

```js
import { run } from './engine/govern.mjs';
await run(process.argv.slice(2), { workflow: new URL('../references/workflow.json', import.meta.url) });
```

**Why not one CLI that finds the flow by itself:** packs keep their files in different places, and the existing pack's
skills and tests call fixed paths. A CLI per pack keeps those paths without teaching the engine about them.

**Copying the engine into a pack:** a pack that is installed into other repositories can't depend on the kit's folder.
It copies `engine/` and `lib/` with a sync script, and records the kit's commit in a header line of each copied file.
A test of the pack fails when the copy differs from what that commit had.

### Loading a flow (`context.mjs`)

1. Read the pack's `workflow.json` with `loadWorkflow`. The loader checks shapes only: it never reads a profile.
2. If `<project>/<stateDir>/workflow.json` exists, it replaces the pack's file, as a project-level override. It is
   checked the same way with the pack's `hooks`, and may not set its own: the version rule belongs to the pack, so it
   stays the same as the pack's other files. (The project's own commands in `checks` do run: the project is the
   user's repository.)
3. Read the profile, `<stateDir>/<profile>` (default `profile.json`), or `{}`.
4. Resolve values written as `{ "profile": "a.b", "default": … }` against the profile: `baseBranch`,
   `protectedBranches`, `maxMinutes`, path variables and `evidenceIf.profile`. Each resolved value is checked as a
   plain value would be; `main` and `master` are always added to the protected branches.
5. Import `hooks` from the pack's flow folder, if given. The only hook today is
   `normalizeVersion(file, text, profile)`, which returns the text with the project's version masked.

### Ids

- The **record id** names `<stateDir>/governance/<id>.json`: the ticket with `ticket: true`, otherwise the change
  name.
- The **change name** names `<stateDir>/runs/<change>/` and the OpenSpec change. With a ticket it defaults to
  `<ticket in lower case>-<branch after the first "/">`, as today. Without a ticket it is the OpenSpec change name; a
  lane without a proposal gets the slug of `--title`.
- Output keeps the key `ticket` for packs with `ticket: true`, and uses `id` otherwise.

### Evidence

- Unchanged contract: `<stateDir>/runs/<change>/<agent>.json` with `status`, `summary`, `git` (the stamp) and
  `findings`. A `fail` passes only when every `blocker` finding has a live exception.
- The stamp hashes the files in the agent's scope (`evidenceScopes`). The version is masked with the hook, except for
  the agents in `versionSensitive`.
- **History:** `write` moves the previous `<agent>.json` into `history/` before writing the new one, and copies the
  `.md` as it stands (an agent may write its new `.md` before calling `write`, so moving it would lose that). Both are
  named `<agent>.<generatedAt with ":" and "." replaced by "-">[.<n>].json|md`, adding a counter when the name is
  taken. `verify` doesn't read `history/`.
- **Per task:** evidence of a per-task group's phases goes in `runs/<change>/task-<id>/` (`evidence write --task`),
  so a task never reuses another task's evidence. Evidence of other phases stays in `runs/<change>/`. Once a later
  task starts, an earlier task's evidence is superseded (every task folder counts, whether or not the task is checked
  in `tasks.md`): later work is expected to change its files, so gates,
  `preCheck` and `audit` check it for presence and status only, and check the latest task's evidence fully.
- **Check phases** leave evidence like agents do: stamped (default scope), and moved to `history/` when replaced.
  `next` on a check phase says the engine runs it on `complete`.

### Freezing

A gate with `freezesCode` saves a snapshot: a hash of each changed file, and the full text of each `versionOnly` file.
A later phase with `checkFrozenSince` (and `audit`) compares against it. A file may change if it matches
`freeze.allowed`, or if it is a `versionOnly` file whose only change, after `normalizeVersion`, is the version.
Snapshot files are hashed directly, so after a merge into the base branch a real change is still found.

### Per-task phases

- Tasks come from `openspec/changes/<change>/tasks.md` through `readTasks`. Without that file (a lane with no
  proposal) there is one task, `1`.
- The record keeps `task` (the current id) and `doneTasks`. When the group's last phase completes, the task is added
  to `doneTasks`. The next task is the first one that is neither checked in `tasks.md` nor in `doneTasks`. When none is
  left, the flow moves past the group.
- Returning to the group's id (a reject, or a `returns` entry) clears `doneTasks` and resumes at the first unchecked
  task, or the last task if every one is checked.
- `next` shows the task's id, text and test exception, so the gate can list exceptions.

### Retry limit

A KO is a `complete-refused` event. `next` counts the KO of the current phase since that phase last completed, across
returns and re-entries. Above `maxRetries` it adds `askPerson: true` and a message: stop and ask a person. It doesn't
block anything; a person decides.

### Check phases

Completing a `check` phase runs its `command`, or each of `checks`, with `spawnSync` and the shell of the system, in
the project folder. The exit codes and the last 200 lines of output become the evidence `<phase id>` (`pass` or
`fail`). Only `checks` and `command` from the pack's flow, or the project's override, are ever run.

### A failed phase going back

A refused completion stays in its phase, as today. A phase with `onFail: "return"` instead goes back to its resolved
return when its own evidence is `fail`, records a KO, and clears the phases from the target on, like a rejection.
Once that phase's KO exceed `maxRetries` it stays instead, so `next` asks a person at once rather than after one more
round. This
is how an audit's KO sends a task back to its code phase without a person. Gates still need a person.

### Lane inputs and sign-offs

A lane's `inputs` are passed to agents as they are, next to the ids and branches: the engine doesn't read them. A
lane's `signoffs` maps a gate to names; `approve` at that gate needs `--<name> <text>` for each, and the gate decision
records them. This replaces any pack's own words for these ideas.

### Scope

`scope` compares changed files with the change's `tasks.md`, `design.md` and `proposal.md`. It needs an OpenSpec
change, so with `sdd: "none"` it is refused. `ignore` applies to changed files everywhere (scope and freezing);
`scopeIgnore` only to scope. Stamps hash the files in the agent's scope, leaving out only the engine's own `runs/` and
`governance/` folders.

### Fixed rules in the engine

- `approve` and `reject` need `--by`. A name equal to an agent of the flow is refused.
- The engine never pushes, commits, resets or deletes. Git is only read.
- `start` warns on a protected branch, and `next` passes `protectedBranches` to the agent in its inputs.
- Evidence is kept in `history/` when replaced.

### Messages

`messages.mjs` holds each text once per language, with placeholders. The `es` texts are copied from the existing
engine word for word, so the existing pack sees the same output. A missing `en` or `es` text fails a test.

### Board

The board keeps its three modes and its view model, and gains `--once` for the terminal mode (one frame, then exit),
which tests use. Every name it shows comes from the flow: phase names, agents, the
close agent and mode, and the slow limit (`maxMinutes` of the phase, resolved against the profile, or `--slow`).

## Risks / Trade-offs

- [A line-by-line move keeps the old code's shape, including long functions] → Intended: same behaviour first. Clean
  up later, with the tests in place.
- [The existing pack's output must match exactly] → Its test suite runs unchanged, and a manual run of every command
  is compared with the old engine before switching.
- [The hook runs pack code inside the engine] → Only a pure function on text, imported from the pack's own folder. The
  engine never runs a shell command from the flow except `checks`.
- [Two copies of the engine (kit and pack) can drift] → The pack's test compares its copy with the recorded commit.

## Migration Plan

1. Build the engine in the kit with its own tests, using a made-up pack.
2. In the existing pack, on a branch that isn't protected: write its `workflow.json` and `hooks.mjs`, sync the engine,
   replace its scripts with the thin CLIs, and run its test suite unchanged.
3. Compare the old and new output of every command on a scratch repository.
4. Rollback: the old scripts are in the pack's history; reverting the pack's commits restores them.

## Open Questions

- Whether the board should show per-task progress (task 3 of 7). It doesn't change the format; the board can add it
  later.
