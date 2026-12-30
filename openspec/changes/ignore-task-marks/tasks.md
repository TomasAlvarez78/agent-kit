# Tasks

## 1. Task marks

- [ ] 1.1 Leave the marks of the change's own `tasks.md` out of the stamp, in `engine/stamp.mjs` with a helper in `lib/tasks.mjs`, and update "Tested by" in the engine delta. Verify with the new tests in `test/engine/evidence.test.js`: "task marks: ticked and unticked", which fails without the fix, and "task marks: plan changed" and "task marks: another file", which guard against ignoring too much

## Workflow follow-up

- After the task, `npm test` passes with no existing test changed.
- Audit as `AGENTS.md` says, only if the user agrees to send this change to agy.
- Archive the change only after the user approves, then run `openspec validate --specs --strict`.
- The packs sync their copy of the engine in their own repositories, each with the user's OK.
