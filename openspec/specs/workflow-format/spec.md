# workflow-format Specification

## Purpose

Defines what a pack can declare in `workflow.json`: the variables of its flow and their defaults, its phases and
lanes, which mistakes are rejected when the file is loaded, and how the flow for one lane is resolved.

## Requirements

### Requirement: Missing fields take their defaults
A pack SHALL be able to leave out any variable. The loaded flow SHALL use the documented default for it: `ticket`
false, `sdd` "openspec", `tests` "after", `unit` "change", `auditor` "none", `checks` empty, `maxRetries` 2,
`isolation` "worktree", `stateDir` ".agents/<name>", `language` "es", `targets` ["claude"], no `returns`, no `close`,
`evidence` of an agent phase `[agent]`, and one lane named "default" with every phase.

#### Scenario: Minimal file
- **WHEN** a file has only `version`, `name` and one agent phase
- **THEN** the loaded flow has every default above, and `stateDir` is `.agents/<name>`

#### Scenario: Given value wins
- **WHEN** a file sets `tests` to "first"
- **THEN** the loaded flow has `tests` "first" and the defaults for everything else

Tested by: test/workflow.test.js "defaults: minimal file", "defaults: given value wins"

### Requirement: Mistakes are rejected with a clear message
Loading SHALL fail for a field that isn't documented, at the top level or in a phase, lane or `close`; a value of the
wrong type or outside the documented ones; a duplicate phase id; or a reference to a phase id that doesn't exist. Each
error SHALL name the field or phase and what is allowed. All errors SHALL be reported together.

#### Scenario: Unknown top-level field
- **WHEN** a file has the field `tickets`
- **THEN** loading fails, and the message names `tickets` as unknown

#### Scenario: Unknown phase field
- **WHEN** a phase has the field `agnet`
- **THEN** loading fails, and the message names the phase and `agnet`

#### Scenario: Value outside the allowed ones
- **WHEN** a file sets `tests` to "sometimes"
- **THEN** loading fails, and the message lists "first" and "after"

#### Scenario: Wrong type
- **WHEN** `maxRetries` is "2" or -1
- **THEN** loading fails, and the message says it must be a whole number of 0 or more

#### Scenario: Duplicate id
- **WHEN** two phases, one of them inside a group, have the same id
- **THEN** loading fails, and the message names the id

#### Scenario: Unknown phase id
- **WHEN** `returns`, `summaryOf` or a lane names a phase id that isn't in `phases`
- **THEN** loading fails, and the message names that id

#### Scenario: Several mistakes
- **WHEN** a file has two mistakes
- **THEN** both are reported

Tested by: test/workflow.test.js "errors: unknown top-level field", "errors: unknown phase field", "errors: value outside the allowed ones", "errors: wrong type", "errors: duplicate id", "errors: unknown phase id", "errors: several mistakes"

### Requirement: Pack data is kept
Top-level fields whose names start with `x-` SHALL be kept unchanged in the loaded flow.

#### Scenario: Pack data
- **WHEN** a file has a field `x-notes`
- **THEN** it loads, and the field is in the result unchanged

Tested by: test/workflow.test.js "pack data"

### Requirement: Fixed rules can't be turned off
The loaded flow SHALL always include the fixed rules: no agent approves a gate; no push, force or hard reset; no
commits on protected branches; evidence is never deleted. A file SHALL NOT be able to change them. `main` and
`master` SHALL always be protected, and a pack's `protectedBranches` SHALL only add to them.

#### Scenario: File tries to set the rules
- **WHEN** a file has a `fixedRules` field
- **THEN** loading fails, and the message says the fixed rules belong to the engine

#### Scenario: Agent on a gate
- **WHEN** a gate phase has `agent` or `steps`
- **THEN** loading fails, and the message says a gate is decided by a person

#### Scenario: Rules can't be changed after loading
- **WHEN** code changes a field of the loaded flow's fixed rules
- **THEN** the fixed rules stay as they were

#### Scenario: Adding protected branches
- **WHEN** a file sets `protectedBranches` to ["develop"]
- **THEN** the protected branches are `main`, `master` and `develop`

Tested by: test/workflow.test.js "fixed rules: file tries to set the rules", "fixed rules: agent on a gate", "fixed rules: can't be changed after loading", "fixed rules: adding protected branches"

### Requirement: Phase types
Each phase SHALL be of type `agent`, `gate`, `check` or `per-task`. An agent phase SHALL name an agent. A check phase
SHALL have a command, or the flow SHALL have at least one entry in `checks`. A per-task phase SHALL hold a non-empty
list of phases, none of them per-task. `steps` SHALL be a non-empty list of agent names, without `{auditor}`.

#### Scenario: Agent phase without an agent
- **WHEN** an agent phase has no `agent`
- **THEN** loading fails, and the message names the phase

#### Scenario: Check phase with nothing to run
- **WHEN** a check phase has no `command` and `checks` is empty
- **THEN** loading fails, and the message names the phase

#### Scenario: Nested group
- **WHEN** a per-task phase contains another per-task phase
- **THEN** loading fails, and the message names both

#### Scenario: Bad steps
- **WHEN** an agent phase has `steps` empty, or with `{auditor}` in it
- **THEN** loading fails, and the message names the phase and `steps`

Tested by: test/workflow.test.js "phase types: agent phase without an agent", "phase types: check phase with nothing to run", "phase types: nested group", "phase types: bad steps"

### Requirement: Phases depend on the variables
A phase with `when` SHALL be kept only if every variable it names has the given value, or one of the given values.
With `auditor` "none", phases whose agent is `{auditor}` SHALL be dropped; otherwise `{auditor}` SHALL be replaced by
the auditor. This SHALL apply inside groups too, and with `unit` "change" a group left with no phases SHALL be
dropped.

#### Scenario: No SDD
- **WHEN** `sdd` is "none" and a phase has `when: { "sdd": "openspec" }`
- **THEN** the resolved flow doesn't have that phase

#### Scenario: Auditor replaced
- **WHEN** `auditor` is "agy" and a phase has agent `{auditor}`
- **THEN** that phase's agent is "agy" in the resolved flow

#### Scenario: No auditor
- **WHEN** `auditor` is "none" and a phase inside a group has agent `{auditor}`
- **THEN** the resolved group doesn't have that phase

#### Scenario: Any of several values
- **WHEN** a phase has `when: { "tests": ["first", "after"] }`
- **THEN** it is kept for both values

Tested by: test/workflow.test.js "when: no SDD", "when: auditor replaced", "when: no auditor", "when: any of several values"

### Requirement: Without SDD, nothing depends on OpenSpec
With `sdd` "none", loading SHALL fail if a kept phase requires a file under `openspec/`, if `close.check` names a path
under `openspec/`, or if `unit` is "task", since the tasks come from the OpenSpec change.

#### Scenario: OpenSpec file without SDD
- **WHEN** `sdd` is "none" and a phase without `when` requires `openspec/changes/{changeId}/proposal.md`
- **THEN** loading fails, and the message names the phase

#### Scenario: OpenSpec close check without SDD
- **WHEN** `sdd` is "none" and `close.check.exists` names `openspec/changes/archive/*-{changeId}`
- **THEN** loading fails, and the message names `close.check`

#### Scenario: Tasks without SDD
- **WHEN** `sdd` is "none" and `unit` is "task"
- **THEN** loading fails

Tested by: test/workflow.test.js "no SDD: OpenSpec file", "no SDD: close check", "no SDD: tasks"

### Requirement: Lanes
A file SHALL declare at least one lane, or none to get the default. A lane MAY have a `description` and a non-empty
list of top-level phase ids, which its flow SHALL keep in file order. A lane without `phases` SHALL run every phase. A
group SHALL run whole or not at all. Resolving a lane that doesn't exist SHALL fail and list the lanes.

#### Scenario: Short lane
- **WHEN** the lane `fix` lists `approve-merge` and `each-task`, in that order
- **THEN** its resolved flow has only those phases, with `each-task` first as in the file

#### Scenario: Lane names a phase inside a group
- **WHEN** a lane lists `code`, which is inside a group
- **THEN** loading fails, and the message says to name the group

#### Scenario: Empty lanes
- **WHEN** `lanes` is `{}`, or a lane has `phases: []`
- **THEN** loading fails, and the message names `lanes` or the lane

#### Scenario: Unknown lane
- **WHEN** a flow is resolved for a lane that isn't declared
- **THEN** it fails, and the message lists the declared lanes

Tested by: test/workflow.test.js "lanes: short lane", "lanes: phase inside a group", "lanes: empty lanes", "lanes: unknown lane"

### Requirement: Close
`close` SHALL name an agent, and MAY have `mode`, `exceptLanes` and a `check` with `exists` and/or `absent` paths.
Every lane in `exceptLanes` SHALL be declared. The resolved flow of a lane in `exceptLanes` SHALL have no close.

#### Scenario: Excepted lane
- **WHEN** `close.exceptLanes` is ["fix"]
- **THEN** the resolved `fix` lane has no close, and the other lanes have it

#### Scenario: Unknown excepted lane
- **WHEN** `close.exceptLanes` names a lane that isn't declared
- **THEN** loading fails, and the message names that lane

#### Scenario: Empty check
- **WHEN** `close.check` has neither `exists` nor `absent`
- **THEN** loading fails, and the message names `close.check`

Tested by: test/workflow.test.js "close: excepted lane", "close: unknown excepted lane", "close: empty check"

### Requirement: Gate summaries skip dropped phases
A gate's `summaryOf` entries that a lane doesn't run SHALL be left out of that lane's resolved gate.

#### Scenario: Summary of a dropped phase
- **WHEN** a gate's `summaryOf` names a phase that the lane drops
- **THEN** the resolved gate's `summaryOf` doesn't have it, and loading doesn't fail

Tested by: test/workflow.test.js "summary: dropped phase"

### Requirement: Rejections only go back
For each `returns` entry, in each lane that runs its source, the lane's resolved flow SHALL map the source to the
nearest phase of that lane at or before the declared target. It SHALL be earlier than the source. A phase inside a group SHALL return only within its
group, and a phase outside SHALL return to a group's id, not into it. Loading SHALL fail otherwise.

#### Scenario: Return goes forward
- **WHEN** `returns` sends `code` to `audit`, and `audit` comes after `code`
- **THEN** loading fails, and the message names both phases

#### Scenario: Declared target dropped
- **WHEN** the phases are `write`, `draft-tests` and the gate `review`, `returns` sends `review` to `draft-tests`, and
  `draft-tests` is dropped because `tests` is "after"
- **THEN** the resolved flow's `returns` maps `review` to `write`

#### Scenario: No phase left to return to
- **WHEN** the declared target and every phase before it are dropped in a lane
- **THEN** loading fails, and the message names the lane and the source phase

#### Scenario: Return into a group from outside
- **WHEN** `returns` sends `approve-merge` to `code`, which is inside a group
- **THEN** loading fails, and the message says to return to the group's id

#### Scenario: Return out of a group
- **WHEN** `returns` sends `audit`, inside a group, to a phase outside it
- **THEN** loading fails

Tested by: test/workflow.test.js "returns: goes forward", "returns: declared target dropped", "returns: nothing left", "returns: into a group", "returns: out of a group"

### Requirement: Phases per task
With `unit` "task", the file SHALL have exactly one per-task phase, without `when`. A lane MAY leave it out, but a lane
that runs it SHALL NOT leave it with no phases.

#### Scenario: Task unit without a group
- **WHEN** `unit` is "task" and no phase is per-task
- **THEN** loading fails, and the message says a per-task phase is needed

#### Scenario: Two groups
- **WHEN** `unit` is "task" and there are two per-task phases
- **THEN** loading fails

#### Scenario: Group with a condition
- **WHEN** `unit` is "task" and the per-task phase has `when`
- **THEN** loading fails

#### Scenario: Group left empty
- **WHEN** `unit` is "task", `auditor` is "none", and the group only has a `{auditor}` phase
- **THEN** loading fails, and the message names the group and the lane

Tested by: test/workflow.test.js "per task: no group", "per task: two groups", "per task: group with a condition", "per task: group left empty"

### Requirement: Test first means a test phase before the code
With `tests` "first", each lane that has a phase with `role` "code" SHALL have a phase with `role` "test" before it.

#### Scenario: Code before the test
- **WHEN** `tests` is "first" and a lane has a code phase but no test phase before it
- **THEN** loading fails, and the message names the lane

Tested by: test/workflow.test.js "tests first: code before the test"

### Requirement: Test exceptions in tasks
With `tests` "first", a task in `tasks.md` SHALL be able to declare `test: after` or `test: none` with a one-line
reason, separated by `—`, `-` or `:`. A declaration without a reason SHALL be an error. Each task SHALL be read with
its id, text, whether it is done, its test mode and its reason, so the gate can list the exceptions.

#### Scenario: Exception with a reason
- **WHEN** a task reads `- [ ] 2.1 Move helpers (test: none — refactor, no behaviour change)`
- **THEN** it is read as task 2.1, not done, with test mode "none" and that reason

#### Scenario: Other separators
- **WHEN** a task ends with `(test: after - hard to check on screen)` or `(test: after: hard to check on screen)`
- **THEN** it is read with test mode "after" and the reason "hard to check on screen"

#### Scenario: Task without an exception
- **WHEN** a task `- [x] 1.1 Add the loader` has no test declaration
- **THEN** it is done, and its test mode is the flow's `tests`

#### Scenario: Exception without a reason
- **WHEN** a task ends with `(test: none)`
- **THEN** reading fails, and the message names the task

Tested by: test/tasks.test.js "exception with a reason", "other separators", "task without an exception", "exception without a reason"

### Requirement: Change id and branch
With `ticket` true, the id SHALL be the ticket in upper case, and the branch `<TICKET>/<slug>`. A ticket SHALL start
with a letter, then letters or digits, a dash and digits. With `ticket` false, the id SHALL be the OpenSpec change
name, or the slug of the title when `sdd` is "none", and the branch `<type>/<slug>`, with a Conventional Commits type.

#### Scenario: With a ticket
- **WHEN** `ticket` is true, the ticket is "abc-12" and the title is "Fix timeout"
- **THEN** the id is "ABC-12" and the branch is "ABC-12/fix-timeout"

#### Scenario: Without a ticket
- **WHEN** `ticket` is false, the change is "add-dark-theme" and the type is "feat"
- **THEN** the id is "add-dark-theme" and the branch is "feat/add-dark-theme"

#### Scenario: Without a ticket or SDD
- **WHEN** `ticket` is false, `sdd` is "none", the title is "  Fix: the Timeout!! " and the type is "fix"
- **THEN** the id is "fix-the-timeout" and the branch is "fix/fix-the-timeout"

#### Scenario: Bad ticket or type
- **WHEN** the ticket is "12", or the type is "feature"
- **THEN** it fails, and the message shows what is allowed

Tested by: test/workflow.test.js "id: with a ticket", "id: without a ticket", "id: without a ticket or SDD", "id: bad ticket or type"

### Requirement: Retry limit
After more than `maxRetries` KO in a row on the same phase, the flow SHALL ask a person instead of retrying.

#### Scenario: Within the limit
- **WHEN** `maxRetries` is 2 and there have been 2 KO in a row
- **THEN** the decision is to retry

#### Scenario: Over the limit
- **WHEN** `maxRetries` is 2 and there have been 3 KO in a row
- **THEN** the decision is to ask a person

Tested by: test/workflow.test.js "retries: within the limit", "retries: over the limit"

### Requirement: agy audits only read-only
With `auditor` "agy", the loaded flow SHALL say that agy runs on a throwaway `git archive` copy with
`--mode plan --sandbox`. No field in the file SHALL be able to change this.

#### Scenario: agy settings
- **WHEN** `auditor` is "agy"
- **THEN** the loaded flow's audit is agy, on a git-archive copy, with args `--mode plan --sandbox`

#### Scenario: Trying to change the args
- **WHEN** a file has an `audit` field
- **THEN** loading fails

Tested by: test/workflow.test.js "agy: settings", "agy: args can't be changed"

### Requirement: State folder stays in the repository
`stateDir` SHALL be a relative path inside the repository, outside `.git` and `.agents/skills`. The name `skills`
SHALL be reserved.

#### Scenario: Path outside or reserved
- **WHEN** `stateDir` is "../state", an absolute path, ".", ".git/state" or ".agents/skills"
- **THEN** loading fails, and the message names `stateDir`

#### Scenario: Reserved name
- **WHEN** `name` is "skills"
- **THEN** loading fails, because `.agents/skills/` holds OpenSpec's skills

Tested by: test/workflow.test.js "state dir: path outside or reserved", "state dir: reserved name"

### Requirement: Example files load
The kit SHALL ship a minimal example (agent, gate, agent) and a kittmux example, and both SHALL load without errors.

#### Scenario: Examples
- **WHEN** each file in `examples/` is loaded and every lane is resolved
- **THEN** none fails

Tested by: test/workflow.test.js "examples load"

### Requirement: Values from the profile
`baseBranch`, `protectedBranches`, a phase's `maxMinutes` and a path variable SHALL accept either a plain value or
`{ "profile": "<dotted path>", "default": <value> }`. The loader SHALL check the default as it checks a plain value.
`baseBranch` SHALL default to "main". `profile`, the profile's file name in `stateDir`, SHALL default to
"profile.json" and have no folders.

#### Scenario: Profile value shape
- **WHEN** `baseBranch` is `{ "profile": "git.baseBranch", "default": "develop" }`
- **THEN** it loads, and `{ "profile": "", "default": 3 }` is rejected

#### Scenario: Bad profile file name
- **WHEN** `profile` is "../profile.json"
- **THEN** loading fails, and the message names `profile`

Tested by: test/workflow.test.js "profile: value shape", "profile: bad file name"

### Requirement: Path variables
`paths` SHALL name path variables, each a relative path or a profile value. `{<name>}` SHALL be usable for a variable
in `files`, `freeze`, `evidenceScopes`, `evidenceIf.changed` and `close.check`, besides `{changeId}`, which is the
change name. An unknown `{…}` name SHALL be rejected.

#### Scenario: Unknown variable
- **WHEN** `freeze.versionOnly` lists `{nope}` and `paths` has no `nope`
- **THEN** loading fails, and the message names `{nope}`

Tested by: test/workflow.test.js "paths: unknown variable"

### Requirement: Files the engine leaves out
`ignore` SHALL list globs of local files that never count as changed files, for `scope` and for freezing. `scopeIgnore`
SHALL list globs that only `scope` leaves out. Both SHALL be non-empty lists when given, and default to none.

#### Scenario: Ignore lists
- **WHEN** `ignore` is ["*.tmp", ".idea/**"]
- **THEN** it loads, and `ignore: []` is rejected

Tested by: test/workflow.test.js "ignore lists"

### Requirement: Evidence scopes
`evidenceScopes` SHALL map agents to the globs whose content their evidence depends on, with a `default` for other
agents (all files when absent). `versionSensitive` SHALL list agents whose stamp doesn't mask the version.

#### Scenario: Scope shape
- **WHEN** `evidenceScopes` is `{ "default": ["**"], "agents": { "dev": ["src/**"] } }`
- **THEN** it loads, and an agent with an empty list is rejected

Tested by: test/workflow.test.js "evidence scopes"

### Requirement: Conditional evidence
A phase's `evidenceIf` SHALL accept `changed`, mapping an evidence name to the files that require it when changed, and
`profile`, mapping an evidence name to true, false or a profile value (`{ "profile", "default" }`) that requires it
when true.

#### Scenario: Both conditions
- **WHEN** a phase has `evidenceIf` with `changed` and `profile` entries
- **THEN** it loads, and a `profile` entry without `profile` is rejected

Tested by: test/workflow.test.js "evidence if"

### Requirement: Freeze rules
`freeze.allowed` SHALL list globs that may change after a freezing gate. `freeze.versionOnly` SHALL list files that may
change only in their version, and SHALL need `hooks`. A phase's `checkFrozenSince` SHALL name an earlier gate with
`freezesCode`.

#### Scenario: Version-only without hooks
- **WHEN** `freeze.versionOnly` is given and `hooks` isn't
- **THEN** loading fails, and the message says a `normalizeVersion` hook is needed

#### Scenario: Frozen since a gate that doesn't freeze
- **WHEN** `checkFrozenSince` names a gate without `freezesCode`, or a later phase
- **THEN** loading fails

Tested by: test/workflow.test.js "freeze: version-only without hooks", "freeze: since a gate that doesn't freeze"

### Requirement: Hooks
`hooks` SHALL be a relative path to an ES module in the flow file's folder or below it. The engine SHALL use only its
`normalizeVersion(file, text, profile)` export.

#### Scenario: Path outside the flow's folder
- **WHEN** `hooks` is "../hooks.mjs" or an absolute path
- **THEN** loading fails, and the message names `hooks`

Tested by: test/workflow.test.js "hooks: path outside"

### Requirement: Lane order and lane settings
`laneOrder` SHALL list every declared lane once, from the lightest to the heaviest, and default to the declaration
order. A lane SHALL accept `inputs`, an object of strings passed as they are to the agents of that lane, and
`signoffs`, mapping a gate of the lane to the names that its approval must give.

#### Scenario: Lane order
- **WHEN** `laneOrder` misses a declared lane, or names an unknown one
- **THEN** loading fails

#### Scenario: Sign-offs at a gate
- **WHEN** a lane's `signoffs` names a phase that isn't a gate of that lane, or a name that isn't kebab-case
- **THEN** loading fails

Tested by: test/workflow.test.js "lanes: order", "lanes: signoffs"

### Requirement: More phase settings
A phase SHALL accept `filesExceptLanes` (declared lanes where its `files` aren't required), `preCheck`
("evidence-verify", to verify all evidence before the phase) and `onFail` ("return" or "stay", default "stay"). A
phase with `onFail` "return" SHALL have an entry in `returns`, and `onFail` SHALL only be on agent and check phases. `close` SHALL accept `evidence`, a non-empty list of
evidence names required to close.

#### Scenario: Unknown lane in filesExceptLanes
- **WHEN** `filesExceptLanes` names a lane that isn't declared
- **THEN** loading fails

#### Scenario: On fail without a return
- **WHEN** a phase has `onFail` "return" and no `returns` entry
- **THEN** loading fails, and the message names the phase

#### Scenario: Close evidence
- **WHEN** `close.evidence` is ["archiver"]
- **THEN** the loaded close has it, and `close.evidence: []` is rejected

Tested by: test/workflow.test.js "phases: files except lanes", "phases: on fail without a return", "close: evidence"
