# Tasks

## 1. State at closing

- [x] 1.1 Record and list in `close` the frozen files changed since the approval, report them in `audit`, and update "Tested by" of "Close records the frozen files". Verify with the new test "closed: changed before closing" in `test/engine/govern.test.js`, which fails without the change

## 2. Later work

- [x] 2.1 Limit what `audit` checks after closing by the branch checked out, with the note for older records in `engine/messages.mjs` in both languages. Move the edit in the existing test "freeze: after a merge" before closing, and update "Tested by" of "Later work doesn't fail a closed change". Verify with the new tests "closed: later commit on the base branch", "closed: another change's branch" and "closed: older record", which fail without the change, and "closed: its own branch" and "closed: uncommitted edit on the base branch", which guard what must still be found

## 3. Found by the audit

- [x] 3.1 Report a frozen file moved to an allowed path, uncommitted, on a protected branch. Verify with the new test "closed: uncommitted rename on the base branch", which fails without the change
- [x] 3.2 Record in `close` the evidence that `evidenceIf` asked for, use it in `audit`, and extend the note for older records. Verify with the new tests "closed: another change's dependencies", "closed: later profile" and "closed: its own dependencies, after a merge", and the extended "closed: older record", which fail without the change

## Workflow follow-up

- After each task, `npm test` passes, and no existing test changes other than "freeze: after a merge".
- Audit the change as `AGENTS.md` says before asking for the merge.
- Archive the change only after the user approves, then run `openspec validate --specs --strict`.
- The packs sync their copy of the engine in their own repositories, each with the user's OK.
