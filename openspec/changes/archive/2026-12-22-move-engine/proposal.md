# Proposal

## Why

The engine that runs flows with gates lives today inside the Mule pack (`mulesoft-agents`): `govern.mjs` (state
machine), `board.mjs` (board) and `stamp-lib.mjs` with `evidence.mjs` (evidence stamps). It works, but Mule details are
written in its code, so no other pack can use it. `workflow-format` now describes a flow as data; this change moves the
engine into the kit, makes it read that data, and lets the Mule pack keep working **exactly as it does today** by
declaring its details in its own `workflow.json`.

### What is Mule in the engine today, and where it goes

| Today, in the code | Becomes |
|---|---|
| `.mule-agents/` folder (`govern.mjs:54,77,127`, `board.mjs:26-35`, `stamp-lib.mjs`, `evidence.mjs`) | `stateDir` |
| `lanes.json` with numbered phases, `owner`, `laneOrder`, lane `bump` / `diagnose` / `requireConsumersAt` | `workflow.json` with ids `"1"`…`"10"`, `agent`, and the new lane fields |
| `.mule-agents/lanes.json` overrides the policy per project | `<stateDir>/workflow.json` overrides the pack's file |
| `.mule-agents/project-profile.json`, `git.baseBranch` (default `develop`), `git.protectedBranches` | `profile` file in `stateDir`, `baseBranch` in the flow, profile overrides |
| `evidenceIfChanged` (pom.xml, mule-artifact.json), ignoring a version-only change (`govern.mjs:141`) | `evidenceIf.changed`, with the pack's `normalizeVersion` hook |
| `evidenceIfProfile` (`munit.required`) | `evidenceIf.profile` |
| `frozenAllowedChanges` with `pom.xml#version` and `{appConfigPath}` | `freeze.allowed` and `freeze.versionOnly`, with path variables |
| `normalizeVersion`: `<version>` of `<project>` in `pom.xml`, the version key of `app-config.yaml` | the pack's `hooks.mjs`, untouched logic |
| `evidence-scopes.json` (scope per agent, `{appConfigPath}`), release-manager not masking the version | `evidenceScopes`, and `versionSensitive` agents |
| Ignored local folders: `.vscode`, `.idea`, `embedded-dw_*` (`govern.mjs:65`) | `ignore` |
| `scope` ignores `openspec/`, `README.md`, `src/test/` (`govern.mjs:363`) | `scopeIgnore` |
| Ticket required, format `TKT-123`, branch `TKT-123/...`, change id `tkt-123-<branch>` (`govern.mjs:81,232,239`) | `ticket: true`; the engine keeps both the record id and the change name |
| Close by `mulesoft-spec-author` `archive`, evidence `mulesoft-spec-author-archive`, archive paths (`govern.mjs:258,360-380`) | `close` with `agent`, `mode`, `evidence`, `check` |
| Phase 1/2 files except in the `audit` lane | `filesExceptLanes` |
| Phase 6 uses `build.maxMinutes` from the profile as its slow limit (`board.mjs:87`) | `maxMinutes: { "profile": "build.maxMinutes" }` |
| `preCheck: evidence-verify`, `checkFrozenSince: 8` | same fields, generic |
| Messages in Spanish | `es` and `en` messages, chosen by `language` |

What stays in the Mule pack (`mulesoft-agents`), and not in the kit: its `workflow.json`, `hooks.mjs`
(`normalizeVersion`, copied from `stamp-lib.mjs`), its agents and skills, and two thin CLI files at the paths its skills
and tests use today. A sync script copies the engine from the kit, with the kit's commit in a header.

### Changes from the approved plan

- The version-only rule can't be a pattern: it parses the `<project>` element of `pom.xml` and a YAML key. It becomes a
  hook module of the pack (`normalizeVersion(file, text, profile)`), so the logic stays in the Mule pack as it is.
- The engine is a set of modules with a `run(argv, { workflow })` entry. Each pack keeps its own small CLI files, so
  the engine never knows a pack's folder names.
- With a ticket there are two ids: the record (`TKT-1`) and the OpenSpec change name (`tkt-1-test`). The engine keeps
  both, as today.
- Returning to a per-task group resumes at the first task of `tasks.md` that isn't checked, because "the first task
  that changed" can't be told reliably.

## What Changes

- New `engine/` modules: the state machine (`start`, `status`, `next`, `complete`, `approve`, `reject`, `lane`,
  `except`, `scope`, `close`, `audit`), evidence stamps (`stamp`, `write`, `verify`), the board (web, terminal, HTML
  snapshot) and messages in `es` and `en`.
- New behaviour for every pack: per-task phases, the retry limit in `next`, previous evidence kept in `history/` when
  a new run replaces it, and `--by` refused when it names one of the flow's agents.
- New `workflow-format` fields: `baseBranch`, `profile`, `hooks`, `paths`, `ignore`, `scopeIgnore`, `evidenceScopes`,
  `versionSensitive`, `freeze`, `laneOrder`; lane `bump`, `diagnose`, `requireConsumersAt`; phase `evidenceIf`,
  `filesExceptLanes`, `preCheck`, `checkFrozenSince`, `maxMinutes` from the profile; `close.evidence`.
- A `bin/` CLI for the kit's own use, which takes `--workflow <file>`.

## Capabilities

### New Capabilities
- `engine`: how a change moves through a flow: records, evidence, gates, returns, freezing, closing and auditing.
- `board`: what the board shows, read-only.

### Modified Capabilities
- `workflow-format`: new fields for what packs need, without naming any pack.

## Impact

- New: `engine/*.mjs`, `bin/*.mjs`, tests in `test/engine/`. `lib/workflow.mjs` gains the new fields.
- The Mule pack changes in its own repository, in a later task of this change, on a branch that isn't protected. Its
  test suite must pass without changing a test.
- Fixed rules: none is removed. Two are enforced more strictly: `--by` can't be an agent of the flow, and replaced
  evidence is kept in `history/` instead of being overwritten.

## Out of scope

- The terminal board redesign (its own plan, done later on `engine/board.mjs`).
- The `new-pack` template (step 3) and the kittmux pack (step 4).
- Running phases in parallel.
- Changing any Mule rule: the Mule flow is moved, not redesigned.
