# Spec Delta

## ADDED Requirements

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
