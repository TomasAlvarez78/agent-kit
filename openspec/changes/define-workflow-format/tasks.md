# Tasks

## 1. Loading and checking workflow.json

- [x] 1.1 Add `lib/workflow.mjs` with `loadWorkflow(json)`: defaults, documented fields only (top level, phases, lanes, `close`), types and allowed values, `x-` fields, phase types including `per-task`, duplicate and unknown ids, all errors reported together. Verify with the "defaults", "errors", "pack data" and "phase types" tests in `test/workflow.test.js`
- [x] 1.2 Add the fixed rules: frozen `fixedRules`, rejecting `fixedRules` in the file and `agent` or `steps` on a gate, and `main` and `master` always protected. Verify with the "fixed rules" tests
- [x] 1.3 Add the checks of `stateDir` and of the reserved name `skills`, and the agy audit settings. Verify with the "state dir" and "agy" tests

## 2. Resolving a flow

- [ ] 2.1 Add `resolve(workflow, lane)` returning `{ lane, phases, returns, close }`: lanes of top-level ids, `when` and `{auditor}` inside groups too, empty groups dropped, `summaryOf` without dropped phases, `close` null for excepted lanes, one `per-task` phase with `unit: "task"`; loading resolves every lane. Verify with the "when", "lanes", "close", "summary" and "per task" tests
- [ ] 2.2 Check each lane when loading: `returns` resolved to the nearest kept phase, only backwards and within group boundaries; `tests: "first"` has a test phase before the code; with `sdd: "none"`, no `openspec/` paths and no `unit: "task"`. Verify with the "returns", "tests first" and "no SDD" tests

## 3. Small rules for the engine

- [ ] 3.1 Add `changeId` and `branchName` (ticket, change name or slug, Conventional Commits types), and `retryDecision`. Verify with the "id" and "retries" tests
- [ ] 3.2 Add `lib/tasks.mjs` with `readTasks(markdown, workflow)`: id, text, done, test mode and reason of each task. Verify with `test/tasks.test.js`

## 4. Examples and docs

- [ ] 4.1 Add `examples/minimal.workflow.json` (agent, gate, agent) and `examples/kittmux.workflow.json`, from design.md. Verify with the "examples load" test
- [ ] 4.2 Add a short `README.md`: what the kit is, the format with a link to the spec, and how to run the tests. Verify that its commands run as written

## Workflow follow-up

- Audit each task with agy, sending only the diff and the test output.
- Archive the change only after the user approves, then run `openspec validate --specs --strict`.
