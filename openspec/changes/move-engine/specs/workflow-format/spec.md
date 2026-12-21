# Spec Delta

## ADDED Requirements

### Requirement: Values from the profile
`baseBranch`, `protectedBranches`, a phase's `maxMinutes` and a path variable SHALL accept either a plain value or
`{ "profile": "<dotted path>", "default": <value> }`, resolved against the project's profile file
(`<stateDir>/<profile>`, default `profile.json`). `baseBranch` SHALL default to "main". `profile` SHALL be a file name
without folders.

#### Scenario: Profile value wins
- **WHEN** `baseBranch` is `{ "profile": "git.baseBranch", "default": "develop" }` and the profile sets it to "trunk"
- **THEN** the resolved base branch is "trunk", and "develop" without that profile value

#### Scenario: Bad profile file name
- **WHEN** `profile` is "../profile.json"
- **THEN** loading fails, and the message names `profile`

Tested by: test/workflow.test.js "profile: value wins", "profile: bad file name"

### Requirement: Path variables
`paths` SHALL name path variables, each a relative path or a profile value. `{<name>}` SHALL be replaced by the
variable in `files`, `freeze`, `evidenceScopes`, `evidenceIf.changed` and `close.check`, as `{changeId}` is. An
unknown `{…}` name SHALL be rejected.

#### Scenario: Variable used
- **WHEN** `paths` has `configPath` and `freeze.versionOnly` lists `{configPath}`
- **THEN** the resolved freeze names the variable's path

#### Scenario: Unknown variable
- **WHEN** a path uses `{nope}`
- **THEN** loading fails, and the message names `{nope}`

Tested by: test/workflow.test.js "paths: variable used", "paths: unknown variable"

### Requirement: Files the engine leaves out
`ignore` SHALL list globs of local files that never count as changes (editor and tool folders). `scopeIgnore` SHALL list
globs that the scope check leaves out. Both SHALL be non-empty lists when given, and default to none.

#### Scenario: Ignore lists
- **WHEN** `ignore` is ["*.tmp", ".idea/**"]
- **THEN** it loads, and `ignore: []` is rejected

Tested by: test/workflow.test.js "ignore lists"

### Requirement: Evidence scopes
`evidenceScopes` SHALL map agents to the globs whose content their evidence depends on, with a `default` for other
agents (all files when absent). `versionSensitive` SHALL list agents whose stamp doesn't mask the version.

#### Scenario: Scope of an agent
- **WHEN** `evidenceScopes` gives `dev` ["src/**"] and `default` ["**"]
- **THEN** the scope of `dev` is ["src/**"] and of any other agent ["**"]

Tested by: test/workflow.test.js "evidence scopes"

### Requirement: Conditional evidence
A phase's `evidenceIf` SHALL accept `changed`, mapping an agent to the files that require its evidence when changed, and
`profile`, mapping an agent to a profile path, or `{ path, default }`, that requires it when true.

#### Scenario: Both conditions
- **WHEN** a phase has `evidenceIf` with `changed` and `profile` entries
- **THEN** it loads, and a `profile` entry without `path` is rejected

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
`hooks` SHALL be a path to an ES module, relative to the flow file and inside the pack's folder. The engine SHALL use
only its `normalizeVersion(file, text, profile)` export.

#### Scenario: Path outside the pack
- **WHEN** `hooks` is "../other/hooks.mjs" or an absolute path
- **THEN** loading fails, and the message names `hooks`

Tested by: test/workflow.test.js "hooks: path outside the pack"

### Requirement: Lane order and lane settings
`laneOrder` SHALL list every declared lane once, from the lightest to the heaviest, and default to the declaration
order. A lane MAY have `bump` ("patch", "minor", "major" or null), `diagnose` (a short word passed to agents) and
`requireConsumersAt` (a gate of that lane).

#### Scenario: Lane order
- **WHEN** `laneOrder` misses a declared lane, or names an unknown one
- **THEN** loading fails

#### Scenario: Consumers at a gate
- **WHEN** a lane's `requireConsumersAt` names a phase that isn't a gate of that lane
- **THEN** loading fails

Tested by: test/workflow.test.js "lanes: order", "lanes: consumers at a gate"

### Requirement: More phase settings
A phase SHALL accept `filesExceptLanes` (declared lanes where its `files` aren't required) and `preCheck`
("evidence-verify", to verify all evidence before the phase). `close` SHALL accept `evidence`, a list of evidence names
required to close.

#### Scenario: Unknown lane in filesExceptLanes
- **WHEN** `filesExceptLanes` names a lane that isn't declared
- **THEN** loading fails

#### Scenario: Close evidence
- **WHEN** `close.evidence` is ["archiver"]
- **THEN** the loaded close has it, and `close.evidence: []` is rejected

Tested by: test/workflow.test.js "phases: files except lanes", "close: evidence"
