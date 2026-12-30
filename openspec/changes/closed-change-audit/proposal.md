# Proposal

## Why

`audit` compares the code frozen by a gate with the files as they are today, even long after the change was closed. Any
later change that touches one of those files makes the audit of the closed one fail, although nothing was wrong with it.
The more a project advances, the more its old audits fail, and a real problem can't be told from normal work.

## What Changes

- `close` records which frozen files had changed since the approval, and lists them. It still closes the change.
- `audit` of a closed change always reports what `close` recorded.
- It reports what changed after closing only where that can't be another change's work: on the change's own branch, and
  uncommitted edits on a protected branch. Later commits on the base branch, and work on other branches, no longer count.
- **BREAKING**: today, a commit on the base branch that changes a frozen file after closing makes `audit` fail. It won't.
- `close` also records which evidence `evidenceIf` asked of the change. `audit` uses that list, so another change's
  dependencies, or a later profile, don't make it ask for evidence that this one never needed.
- A change closed before this update has nothing recorded. `audit` says so in a note, without failing.

An open change is audited as before.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `engine`: the freeze covers an open change wherever it is, and a closed one as described above; `close` records the
  state of the frozen files and the evidence needed.

## Impact

- Changed: `engine/govern.mjs`, `engine/messages.mjs`, and `test/engine/govern.test.js`.
- One existing test changes: "freeze: after a merge" edits the file after closing, which is the behaviour being
  corrected. It will do it before closing.
- Records get two more fields when they are closed. Older records are still read.
- No options or dependencies are added. Packs get the fix when they sync their copy of the engine.
- Fixed rules of `AGENTS.md`: none is touched. Gates, and the freeze before closing, stay as they are.

## Out of scope

- Refusing to close when a frozen file changed.
- Exceptions that expire after the change was closed: `audit` still reports them.
- Checking the other parts of a closed record in a different way.
- A base branch that isn't protected: closing there still makes it the change's own branch, as today.
- Syncing the packs.
