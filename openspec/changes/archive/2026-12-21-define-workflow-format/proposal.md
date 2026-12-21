# Proposal

## Why

One orchestration with gates already exists, for Mule integrations: a state machine (`govern.mjs`), a board
(`board.mjs`) and a policy file (`lanes.json`). Most of it is data, but some Mule details are written in the code, and
a ticket is required everywhere. A second flow is now needed, for changes to kittmux. Before moving the engine, both
flows need to fit in one file format, `workflow.json`, so that each kind of project is data and the engine stays
common.

The format comes from comparing the two flows, not from guessing what is common.

### What both flows share (already data in `lanes.json`)

| Concept | Mule today | kittmux (on paper) |
|---|---|---|
| Phases of type agent or gate | 10 phases, 3 gates | 9 phases, 2 gates |
| Several agents in one phase (`steps`) | phase 4: developer, then munit-creator | — |
| Evidence an agent must leave | `evidence`, `evidenceIfChanged`, `evidenceIfProfile` | one per agent |
| Lanes that skip phases | audit, config, fix, feature, breaking | full, and a short `fix` |
| Where a rejection goes back to (`returns`) | `{3:2, 5:4, 6:4, 7:4, 8:4, 10:2}` | KO goes back to the test or code phase |
| Who closes, and the check | spec-author `archive`, change found in the archive | planner `archive`, same check |
| Gate summary of earlier phases | `summaryOf` | same |
| Code frozen after a gate | `freezesCode` at phase 8 | the merge gate |

### What is Mule but is written in the engine's code

| Where | What |
|---|---|
| `govern.mjs:54,77,127`, `board.mjs:26-35` | the `.mule-agents/` folder |
| `govern.mjs:141` | a change of only the version in `pom.xml` / `app-config` doesn't count |
| `govern.mjs:258`, `board.mjs:73` | `mulesoft-spec-author` closes with `openspec archive` |
| `govern.mjs:360-380` | `openspec/changes/...` and archive paths |
| `board.mjs:87` | phase 6 uses `build.maxMinutes` as its limit |
| `govern.mjs:81,232` | the ticket `TKT-123` and the branch `TKT-123/...` are required |

### What kittmux needs and Mule doesn't have

- **Phases per task**: test, code, checks and audit repeat for each task of `tasks.md`, with one commit per task.
- **Checks run by a script**, with no agent: `npm test`, which includes the architecture test.
- **Test first (TDD)**: one agent writes the failing test from the spec, another writes the code. Mule keeps tests
  after the code, because the AI has little Mule and MUnit knowledge.
- **No ticket**: the id is the OpenSpec change name, and the branch is `<type>/<slug>`.
- **An auditor from another model family** (agy), run on a throwaway copy, sandboxed.
- **A retry limit**: after N KO in a row, a person is asked.

## What Changes

- Define `workflow.json`: the variables of a flow and their defaults, phases (agent, gate, check), a per-task group,
  lanes, returns, close, and conditions that include or drop a phase depending on the variables.
- Add a loader that reads `workflow.json`, fills in defaults, rejects mistakes with clear messages, and returns the
  flow that applies to one lane.
- Add the small pure rules the engine will need from this format: the change id and branch name, the retry decision,
  and reading the test exception of each task in `tasks.md`.
- Two example files: a minimal generic one (agent, gate, agent) and kittmux's.
- The fixed rules of `AGENTS.md` live in the engine. The format can add protected branches and gates, but has no
  setting that removes a fixed rule.

## Capabilities

### New Capabilities
- `workflow-format`: what a pack can declare in `workflow.json`, its defaults, which mistakes are rejected, and how a
  flow is resolved for a lane.

### Modified Capabilities
None.

## Impact

- New: `lib/workflow.mjs`, `lib/tasks.mjs`, their tests, `examples/`, `README.md`.
- Nothing in the Mule or kittmux repositories changes. No dependencies.
- Touches the fixed rules of `AGENTS.md` only by making them impossible to turn off from `workflow.json`. It removes
  none.

## Out of scope

- Moving `govern.mjs` and `board.mjs` into the kit, and declaring the Mule pack (step 2). Mule-only fields
  (`evidenceIfChanged`, `evidenceIfProfile`, `frozenAllowedChanges`, version-only changes, `bump`,
  `requireConsumersAt`) are added there, with their own change, so the Mule flow keeps working the same.
- The `new-pack` template (step 3) and the kittmux pack (step 4).
- Running phases in parallel. Nothing in the format prevents adding it later, with its own change.
