# Tasks

## 1. The new workflow fields

- [x] 1.1 Add the new fields to `lib/workflow.mjs`, checking shapes only: profile values, `profile`, `paths` and their placeholders, `ignore`, `scopeIgnore`, `evidenceScopes`, `versionSensitive`, `evidenceIf`, `freeze`, `hooks`, `laneOrder`, lane `inputs` and `signoffs`, phase `filesExceptLanes` / `preCheck` / `onFail` / `checkFrozenSince`, `close.evidence`. Verify with the tests of the `workflow-format` delta in `test/workflow.test.js`

## 2. Loading a flow and its messages

- [x] 2.1 Add `engine/context.mjs` (flow, project override without hooks, profile, resolved and re-checked values, hooks, path variables) and the made-up pack's `workflow.json` and `hooks.mjs` in `test/fixtures/demo-pack/`. Verify with `test/engine/context.test.js`
- [x] 2.2 Add `engine/messages.mjs` with every text in `es` and `en`. Verify with `test/engine/messages.test.js`

## 3. Evidence

- [x] 3.1 Add `engine/stamp.mjs` (scopes, hashes with the hook, freshness, differs from base) and `engine/evidence.mjs` with `bin/evidence.mjs` and the made-up pack's evidence CLI (stamp, write with history, verify). Verify with `test/engine/evidence.test.js`

## 4. The state machine

- [x] 4.1 Add `engine/govern.mjs`, `bin/govern.mjs` and the made-up pack's CLI, with `start`, `status` and `next`. Verify with the "start", "status" and "next" tests in `test/engine/govern.test.js`
- [x] 4.2 Add `complete` (with `preCheck`, `filesExceptLanes` and check phases), conditional evidence, `except`, `approve` with sign-offs, `reject`, `onFail` and `lane`. Verify with the "complete", "check", "except", "evidence if", "gates", "reject", "on fail" and "lane" tests
- [x] 4.3 Add freezing, `scope`, `close` and `audit`. Verify with the "freeze", "scope", "close" and "audit" tests
- [x] 4.4 Add per-task phases (evidence per task, earlier tasks' evidence superseded) and the retry limit. Verify with the "per task" and "retries" tests

## 5. The board

- [x] 5.1 Add `engine/board.mjs`, `bin/board.mjs` and the made-up pack's CLI, reading names, limits and language from the flow, with `--once`. Verify with `test/engine/board.test.js`

## 6. The existing pack (in its own repository, on a branch that isn't protected; each task one commit there, with the user's OK)

- [x] 6.1 Add the pack's `workflow.json` and `hooks.mjs`, translated field by field from its policy and stamp library. Verify that the kit's loader accepts it and resolves every lane
- [x] 6.2 Add the sync script and the copy check test, sync the engine, and replace the pack's engine scripts with thin CLIs at today's paths. Verify that the pack's test suite passes with no test changed
- [ ] 6.3 Compare the output of every command, old engine against new, on a scratch repository, and record the result. Verify that any difference is listed and agreed with the user before the next step

## 7. Docs

- [x] 7.1 Update `README.md`: the engine, the thin CLI of a pack, and syncing a copy. Verify that its commands run as written

## Workflow follow-up

- Audit each task with agy, sending only the diff and the test output. Group 6 is not sent: it is private.
- Archive the change only after the user approves, then run `openspec validate --specs --strict`.
