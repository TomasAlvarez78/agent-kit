# Tasks

## 1. Time of every visit

- [x] 1.1 Add the visit to the phase's totals when a change goes back, by `reject` or by `onFail`, and update "Tested by" in the engine delta. Verify with the new tests "metrics: rejected gate", "metrics: iterations of a rejected phase" and "metrics: sent back by itself" in `test/engine/govern.test.js`, which fail without the fix
- [ ] 1.2 Do the same when a lane change leaves the current phase, and only then. Verify with the new tests "metrics: left by a lane change", which fails without the fix, and "metrics: lane change that stays", which guards against counting twice

## 2. Local times

- [ ] 2.1 Show the terminal board's events in local time, and update "Tested by" in the board delta. Verify with the new test "terminal: local time" in `test/engine/board.test.js`, which fails without the fix

## Workflow follow-up

- After each task, `npm test` passes with no existing test changed.
- Audit as `AGENTS.md` says, only if the user agrees to send this change to agy.
- Archive the change only after the user approves, then run `openspec validate --specs --strict`.
- The packs sync their copy of the engine in their own repositories, each with the user's OK.
