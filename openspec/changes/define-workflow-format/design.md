# Design

## Context

See proposal.md - Why. The engine is a deterministic state machine: no model decides whether a flow moves on. It reads
one `workflow.json` per pack. This change defines that file and a loader for it. The engine itself comes later and
must need nothing else from a pack besides this file and the pack's agents.

## Goals / Non-Goals

**Goals:**
- One file describes a whole flow, with the important choices as named variables with defaults.
- Mistakes are caught when the file is loaded, with a message that names the field and says what to do.
- The fixed rules can't be turned off from the file.

**Non-Goals:**
- Running anything: the loader only reads and checks. Starting agents, git and the board are the engine's job.
- A general JSON Schema. The kit has no dependencies, and a hand-written check gives clearer messages.
- Checking that a named agent exists, or that `stateDir` is ignored by git. The loader only sees the JSON; the engine
  checks both against the pack and the repository.

## Decisions

### The file

```json
{
  "version": 1,
  "name": "kittmux",
  "ticket": false,
  "sdd": "openspec",
  "tests": "first",
  "unit": "task",
  "auditor": "agy",
  "checks": ["npm test"],
  "maxRetries": 2,
  "isolation": "worktree",
  "language": "en",
  "targets": ["claude"],
  "phases": [
    { "id": "propose", "name": "Proposal", "type": "agent", "agent": "planner", "mode": "propose",
      "when": { "sdd": "openspec" }, "files": ["openspec/changes/{changeId}/proposal.md", "openspec/changes/{changeId}/tasks.md"] },
    { "id": "audit-proposal", "name": "Proposal audit", "type": "agent", "agent": "{auditor}",
      "when": { "sdd": "openspec" } },
    { "id": "approve-proposal", "name": "Approve the proposal", "type": "gate",
      "when": { "sdd": "openspec" }, "summaryOf": ["propose", "audit-proposal"] },
    { "id": "each-task", "name": "Each task", "type": "per-task", "phases": [
      { "id": "test", "name": "Failing test", "type": "agent", "agent": "unit-tester", "role": "test",
        "when": { "tests": "first" } },
      { "id": "code", "name": "Code", "type": "agent", "agent": "dev", "role": "code" },
      { "id": "checks", "name": "Checks", "type": "check" },
      { "id": "audit", "name": "Task audit", "type": "agent", "agent": "{auditor}" }
    ] },
    { "id": "approve-merge", "name": "Approve merging", "type": "gate", "freezesCode": true,
      "summaryOf": ["each-task"] }
  ],
  "lanes": {
    "change": { "description": "Anything that changes what a spec says" },
    "fix": { "phases": ["each-task", "approve-merge"], "description": "Brings back what a spec already says" }
  },
  "returns": { "audit-proposal": "propose", "approve-proposal": "propose", "checks": "code", "audit": "code",
    "approve-merge": "each-task" },
  "close": {
    "agent": "planner", "mode": "archive", "exceptLanes": ["fix"],
    "check": { "exists": ["openspec/changes/archive/*-{changeId}"], "absent": ["openspec/changes/{changeId}"] }
  }
}
```

### Variables and defaults

| Field | Default | Values |
|---|---|---|
| `version` | required | `1` |
| `name` | required | kebab-case, not `skills` (OpenSpec keeps its skills in `.agents/skills/`) |
| `ticket` | `false` | `true`: the id is a ticket like `ABC-12`, and the branch is `ABC-12/<slug>` |
| `sdd` | `"openspec"` | `"openspec"` or `"none"` |
| `tests` | `"after"` | `"first"` or `"after"` |
| `unit` | `"change"` | `"change"` or `"task"` |
| `auditor` | `"none"` | `"none"`, `"agy"`, or the kebab-case name of one of the pack's agents |
| `checks` | `[]` | commands that decide by themselves |
| `maxRetries` | `2` | integer ≥ 0 |
| `isolation` | `"worktree"` | `"worktree"` or `"branch"` |
| `stateDir` | `.agents/<name>` | a relative path inside the repository |
| `language` | `"es"` | a two-letter code |
| `targets` | `["claude"]` | one or more of `"claude"`, `"copilot"` |
| `protectedBranches` | `[]` | added to `main` and `master`, which are always protected |
| `lanes` | one lane, `default`, with every phase | |
| `returns` | `{}` | phase id → earlier phase id |
| `close` | `null` | `{ agent, mode, exceptLanes, check: { exists, absent } }` |

Every field is checked for its type and values, at the top level, in each phase, lane and `close`. Any field not
listed is rejected, so a typo is never ignored. A pack's own data goes under top-level keys that start with `x-`, which
the loader passes through untouched. Step 2 turns what the engine needs into real fields, each one with its own
change.

The variables are the ones agreed for the kit's first two packs. `sdd` names OpenSpec and `auditor` names agy on
purpose: they are the tools in use, and a new value is a new change.

### Phases

Phases are an **ordered list with string ids**, not numbered keys. Ids are what `complete`, `approve`, `returns` and
`summaryOf` use, and an existing flow can keep `"1"`…`"10"` as its ids. Ids are unique across the whole file,
including inside groups.

| `type` | Needs | May have |
|---|---|---|
| `agent` | `agent` | `mode`, `steps` (agents in order), `evidence` (default: `[agent]`), `files`, `maxMinutes`, `role`, `when` |
| `gate` | — | `summaryOf`, `freezesCode`, `maxMinutes`, `when`. Never `agent` or `steps`: a person decides |
| `check` | `command`, or a non-empty `checks` | `maxMinutes`, `when`. The exit code decides; the output is saved as evidence |
| `per-task` | `phases` (non-empty, no `per-task` inside) | `when` |

All phases have `id` and `name`. Lists in the file (`phases`, `steps`, `files`, `check.exists`, …) are never empty
when given, and their strings are never empty. The other fields:

| Field | Type |
|---|---|
| `agent` | an agent name (kebab-case), or `{auditor}` |
| `steps` | a non-empty list of agent names, run in order. `agent` is still the phase's owner, the one `next` names. `{auditor}` is not allowed in `steps` |
| `mode`, `command` | a non-empty string |
| `evidence`, `files` | a list of strings. `files` can use `{changeId}` and `*` (any characters except `/`) |
| `maxMinutes` | a number above 0 |
| `summaryOf` | a list of phase ids |
| `freezesCode` | a boolean |
| `role` | `test` or `code`, only on agent phases. Only the test-first check uses it |
| `when` | an object, see below |

- `when` keeps a phase only if each variable it names has the given value, or one of a list of values. It can name
  `ticket`, `sdd`, `tests`, `unit` and `auditor`. Only equality and any-of.
- `"agent": "{auditor}"` uses the `auditor` variable. With `auditor: "none"`, those phases are dropped.
- With `unit: "task"`, the engine repeats the `per-task` phase once per task of `tasks.md`. With `unit: "change"`, it
  runs once. `unit: "task"` needs exactly one `per-task` phase in the file, without `when`, and `sdd: "openspec"`,
  because the tasks come from the OpenSpec change. A lane that skips the proposal, like kittmux's `fix`, has no
  `tasks.md`: the engine runs the group once, as a single task, and that lane should be in
  `close.exceptLanes`. A lane may leave the group out, but a lane that runs it can't
  leave it empty.
- Running phases in parallel is not supported. A field for it would be rejected as unknown; adding it later is a new
  change.

### Lanes and close

- `lanes` has at least one lane. A lane has an optional `description` (string) and optional `phases`: a non-empty
  list of top-level phase ids. Without `phases`, the lane runs every phase.
- `close` needs `agent` (an agent name). It may have `mode` (string), `exceptLanes` (names of declared lanes) and
  `check`, which has `exists` and/or `absent`: lists of paths with `{changeId}` and `*`. At least one of the two.

### Resolving a flow

`resolve(workflow, lane)` returns `{ lane, phases, returns, close }` for one lane:
- `phases`: the lane's ids (or all of them), in file order, with `when` and `{auditor}` applied, inside groups too.
  A lane names top-level ids only; a group runs whole or not at all. A group left with no phases is dropped (with
  `unit: "task"`, that is an error instead).
- `returns`: for this lane only, each kept source phase mapped to its resolved target (below). Different lanes can
  resolve the same entry to different targets.
- `close`: the `close` object, or `null` if the lane is in `exceptLanes`.

Loading resolves every lane once, so a mistake in any lane fails at load time.

After resolving, each lane is checked:
- `tests: "first"`: a `role: test` phase comes before the first `role: code` phase.
- `summaryOf` entries that the lane dropped are left out of the resolved gate, as it has nothing to show for them.
- `returns`, for each source phase in the lane:
  - the target is the nearest phase in the lane that is at or before the declared target. If the declared target was
    dropped, that is the phase before it; if there is none, loading fails;
  - the target must be earlier than the source;
  - a phase inside a group returns only to a phase in the same group. A phase outside a group returns to the group's
    id, never to a phase inside it.

  Returning to a group's id re-enters it at its first phase.
- With `sdd: "none"`, no phase may name a path under `openspec/` in `files`, and neither may `close.check`.

### The id and the branch

- With `ticket: true`, the id is the ticket in upper case. A ticket starts with a letter, then letters or digits, a
  dash and digits (`ABC-12`, `A1-7`). The branch is `<TICKET>/<slug>`.
- Otherwise, the id is the OpenSpec change name, or the slug of the title when `sdd: "none"`. The branch is
  `<type>/<slug>`, where `type` is one of `feat`, `fix`, `docs`, `refactor`, `test`, `perf`, `build`, `ci`, `chore`,
  `style` or `revert`.
- A slug is the title in lower case, with every run of characters other than `a-z` and `0-9` turned into one `-`, with
  no `-` at the ends, and at most 50 characters.

### Fixed rules

The loader always adds a frozen `fixedRules` object to the result. If the file has a `fixedRules` field, or a gate has
`agent` or `steps`, loading fails, and the message names the rule. The engine checks `fixedRules` before any git
action.

### State folder

`stateDir` must be relative and stay inside the repository. Loading fails for an absolute path, a path with `..`, `.`
or an empty path, and anything under `.git` or `.agents/skills`. The engine adds `stateDir` to `.gitignore` if it is
missing.

### Auditing with agy

With `auditor: "agy"`, the result has
`audit: { tool: "agy", args: ["--mode", "plan", "--sandbox"], copy: "git-archive" }`. Nothing in the file can change
`args`: agy never gets write access or `--dangerously-skip-permissions`. This is a safety rule of the kit, not a pack
choice.

### Retries

`retryDecision(workflow, koInARow)` returns `"retry"` while `koInARow <= maxRetries`, and then `"ask-person"`. The
engine counts KO: a failed check, or an agent's `fail` evidence, on the same phase in a row. A person's reject at a
gate resets the count and is not a KO.

### Test exceptions in tasks.md

With `tests: "first"`, a task can end with `(test: after — <reason>)` or `(test: none — <reason>)`. `-` and `:` are
accepted in place of `—`. A missing reason is an error. `readTasks` returns each task's id, text, whether it is done,
its test mode and its reason. The engine lists the exceptions at the next gate. The tester writes only the scenarios of
the change's spec; a new edge case becomes a scenario in the spec, or a note in the audit.

### Why `close` stays separate

Closing runs after the lane ends, and some lanes skip it (`exceptLanes`). It could be a last phase instead, but the
existing flow has a separate close step and state, and step 2 must not change it. Its check is data, not a named
special case.

## Risks / Trade-offs

- [Rejecting unknown fields makes step 2 add fields one by one] → That's intended: each engine field gets a spec and
  a test. `x-` keys hold pack data meanwhile.
- [String ids break the habit of numbered phases] → Numbers still work as strings.
- [`when` could grow into a small language] → Only equality and any-of, on the documented variables. Anything more
  needs a change.
- [The default stateDir `.agents/<name>` sits next to OpenSpec's `.agents/skills/`] → `skills` is a reserved name,
  `.agents/skills` is rejected as `stateDir`, and `.gitignore` ignores `.agents/*` except `skills/`.
- [A misspelled agent name in `auditor` passes the loader] → The engine checks it against the pack's agents before
  the flow starts.

## Open Questions

- When a gate returns to a `per-task` group, which tasks run again: all of them, or only from the first one that
  changed. That is the engine's decision (step 2), and it doesn't change this format.
- A lane without an OpenSpec change (kittmux's `fix`) has no change name for its id. The engine will likely pass the
  slug of the title as the change name; step 2 settles it, without changing this format.
