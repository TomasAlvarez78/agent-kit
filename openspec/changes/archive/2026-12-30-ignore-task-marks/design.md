# Design

## Context

See proposal.md for the motivation. A stamp hashes the raw content of each file in the agent's scope. The only exception
is the version: `freeze.versionOnly` names the files, and the pack's hook masks it. A pack can't use that for
`tasks.md`: those paths don't take `{changeId}`, and the hook is about versions. Its only way out is to leave `tasks.md`
out of the scopes, and then a changed plan goes unnoticed.

The engine already knows this file: per-task phases read `openspec/changes/<change>/tasks.md`, and `lib/tasks.mjs` has
its format.

## Goals / Non-Goals

**Goals:**
- Keep every edit to the plan visible, and ignore only the state of the boxes.

**Non-Goals:**
- A general way to mask parts of files.

## Decisions

- **The engine blanks the boxes before hashing.** A small function in `lib/tasks.mjs`, next to the task format, turns
  every ticked box at the start of a list item into `[ ]`. The stamp uses it for the `tasks.md` of its own change only.
  - Alternative: a new hook, or a new field in `workflow.json`. Each pack would write the same code for a format that
    belongs to OpenSpec, not to the kind of project.
  - Alternative: hash the parsed tasks. Headings, notes and tasks without a number would stop counting.
- **Only a blank box or one with `x` is a mark,** in any case and spacing, as OpenSpec reads it. Any other content, such
  as `[~]`, still counts, and so does an `[x]` in the middle of a line. Boxes of tasks without a number are included,
  since OpenSpec tracks them too.
- **It applies to every agent, reviewers included.** A reviewer may check that no task is left open, and unticking one
  later won't make its review stale. A mark is what an agent says about its work. The work itself, the code and the
  tests, is in the reviewer's scope and still counts.
  - Alternative: a list of agents that see the marks, like `versionSensitive`. The reviewer would keep repeating its
    review after the release, which is part of the problem.
- **Blank is the masked form,** so evidence stamped over a file with no ticked box keeps its hash and stays fresh.

## Risks / Trade-offs

- [A review that reported open tasks stays fresh after they are ticked] → Its text says what it saw, and the person at
  the gate reads it. Finishing a task normally changes files in the reviewer's scope, which does make it stale.
- [Evidence of changes in progress goes stale once after the update] → Only when `tasks.md` has ticked tasks. Update
  packs between changes, or have those agents verify again.
