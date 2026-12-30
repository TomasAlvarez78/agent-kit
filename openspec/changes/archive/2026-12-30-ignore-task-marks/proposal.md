# Proposal

## Why

Ticking a task in `tasks.md` makes stale all evidence whose scope includes that file, as if the plan had changed. Agents
tick tasks as they finish them, so in a change with nothing wrong the specification and review evidence is written
again, sometimes after the release, only because `[ ]` became `[x]`.

## What Changes

- Ticking or unticking a task of the change no longer makes evidence stale, for any agent.
- Adding, removing or rewording a task still does, and so does any other edit to `tasks.md`.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `engine`: adds that the marks of the change's tasks don't count for the freshness of evidence.

## Impact

- Changed: `engine/stamp.mjs`, `lib/tasks.mjs`, and a new test in `test/engine/evidence.test.js`.
- The format of evidence and records doesn't change. No options, messages or dependencies are added.
- In a change in progress, evidence stamped before the update over a `tasks.md` with ticked tasks shows as stale once.
- Packs get the fix when they sync their copy of the engine, with no change to their flows.
- Fixed rules of `AGENTS.md`: none is touched. Gates still refuse stale evidence.

## Out of scope

- Letting a pack choose which agents see the marks.
- Freezing: whether `tasks.md` may change after a freezing gate still depends on the pack's `freeze`.
- How the engine reads tasks, and how per-task phases pick the next one.
- Marks in any other file, including other changes' tasks and archived ones.
- Syncing the packs.
