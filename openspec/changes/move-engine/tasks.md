# Tasks

## 1. The new workflow fields

- [ ] 1.1 Add the new fields to `lib/workflow.mjs`: profile values, `paths` and their placeholders, `ignore`, `scopeIgnore`, `evidenceScopes`, `versionSensitive`, `evidenceIf`, `freeze`, `hooks`, `laneOrder`, lane `bump` / `diagnose` / `requireConsumersAt`, phase `filesExceptLanes` / `preCheck` / `checkFrozenSince`, `close.evidence`. Verify with the new tests in `test/workflow.test.js` named in the `workflow-format` delta

## 2. Loading a flow and its messages

- [ ] 2.1 Add `engine/context.mjs` (flow, project override, profile, resolved values, hooks, path variables) and a made-up pack in `test/fixtures/demo-pack/` (workflow.json, hooks.mjs, thin CLIs). Verify with `test/engine/context.test.js`
- [ ] 2.2 Add `engine/messages.mjs` with every text in `es` and `en`. Verify with `test/engine/messages.test.js` "both languages" and "no missing text"

## 3. Evidence

- [ ] 3.1 Add `engine/stamp.mjs` (scopes, hashes with the hook, freshness, differs from base) and `engine/evidence.mjs` with `bin/evidence.mjs` (stamp, write with history, verify). Verify with `test/engine/evidence.test.js`

## 4. The state machine

- [ ] 4.1 Add `engine/govern.mjs` and `bin/govern.mjs` with `start`, `status` and `next`. Verify with the "start" and "next" tests in `test/engine/govern.test.js`
- [ ] 4.2 Add `complete`, conditional evidence, `approve`, `reject`, `lane` and `except`. Verify with the "complete", "evidence if", "gates", "reject" and "lane" tests
- [ ] 4.3 Add freezing, `scope`, `close` and `audit`. Verify with the "freeze", "scope", "close" and "audit" tests
- [ ] 4.4 Add per-task phases and the retry limit. Verify with the "per task" and "retries" tests

## 5. The board

- [ ] 5.1 Add `engine/board.mjs` and `bin/board.mjs`, reading names, limits and language from the flow. Verify with `test/engine/board.test.js`

## 6. The existing pack

- [ ] 6.1 In the existing pack's repository, on a branch that isn't protected: add its `workflow.json` and `hooks.mjs`, a sync script that copies `engine/` and `lib/` with the kit's commit, a test that the copy matches, and the thin CLIs at today's paths. Verify that its test suite passes with no test changed, and that every command's output matches the old engine on a scratch repository. Commit only with the user's OK

## 7. Docs

- [ ] 7.1 Update `README.md`: the engine, the thin CLI of a pack, and syncing a copy. Verify that its commands run as written

## Workflow follow-up

- Audit each task with agy, sending only the diff and the test output. Task 6.1 is not sent: it is private.
- Archive the change only after the user approves, then run `openspec validate --specs --strict`.
