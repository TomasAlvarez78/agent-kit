# Spec Delta

## MODIFIED Requirements

### Requirement: Code is frozen after a freezing gate
After a gate with `freezesCode` is approved, and until the change is closed, completing a phase with `checkFrozenSince`
and running `audit` SHALL report every file changed since the approval, except `freeze.allowed`, `ignore`,
`versionOnly` files changed only in their version, and the engine's own `runs/` and `governance/`. It SHALL still find
changes after a merge into the base branch. A lane without the freezing gate has nothing to check.

#### Scenario: Version bump allowed
- **WHEN** only the version changes in a `versionOnly` file after the gate
- **THEN** the phase completes

#### Scenario: Other change refused
- **WHEN** another line of a `versionOnly` file, or the profile file, changes after the gate
- **THEN** completing the phase is refused, and the message names the file

#### Scenario: After a merge
- **WHEN** a change that isn't closed is merged into the base branch and a frozen file then changes
- **THEN** `audit` fails and names the file

Tested by: test/engine/govern.test.js "freeze: version bump allowed", "freeze: other change refused", "freeze: after a merge"

## ADDED Requirements

### Requirement: Close records the frozen files
When the lane has a freezing gate, `close` SHALL record which frozen files changed since its approval, with the same
exceptions as the freeze, and SHALL list them. They SHALL NOT stop the change from closing. `audit` SHALL report them
from then on, whatever branch is checked out.

#### Scenario: Changed before closing
- **WHEN** a frozen file changes after the last phase and the change is then closed
- **THEN** `close` closes it and names the file, and `audit` fails and names it even after the file is restored

Tested by: test/engine/govern.test.js "closed: changed before closing"

### Requirement: Close records the evidence needed
`close` SHALL record the evidence that `evidenceIf` requires at that moment, and also the evidence it names that is
there and passes, since after a merge no file differs from the base branch. From then on `audit` SHALL use that list,
whatever files or profile there are later.

#### Scenario: Another change's dependencies
- **WHEN** another change edits a file watched by `evidenceIf.changed` that the closed one didn't touch
- **THEN** `audit` of the closed change exits 0

#### Scenario: Later profile
- **WHEN** the profile asks for an `evidenceIf.profile` evidence only after the change was closed without it
- **THEN** `audit` of the closed change exits 0

#### Scenario: Closed after a merge
- **WHEN** a change that needed that evidence is closed after its merge, and the evidence is then deleted
- **THEN** `audit` fails and names the evidence

Tested by: test/engine/govern.test.js "closed: another change's dependencies", "closed: later profile", "closed: its own dependencies, after a merge"

### Requirement: Later work doesn't fail a closed change
After closing, `audit` SHALL report a further change to a frozen file only when the change's own branch is checked out,
or when the edit is uncommitted on a protected branch or the base branch. When nothing was recorded at closing, and
the branch checked out is another one, it SHALL NOT ask for `evidenceIf.changed` evidence, and SHALL add a note that
the check isn't complete, without failing for that.

#### Scenario: Later commit on the base branch
- **WHEN** a closed change is merged, and a later commit on the base branch changes a frozen file
- **THEN** `audit` of the closed change exits 0

#### Scenario: Another change's branch
- **WHEN** a frozen file is edited, committed or not, on the branch of another change
- **THEN** `audit` of the closed change exits 0

#### Scenario: Its own branch
- **WHEN** a frozen file changes on the closed change's own branch, committed or not
- **THEN** `audit` fails and names the file

#### Scenario: Uncommitted edit on the base branch
- **WHEN** a closed change is merged, and a frozen file has an uncommitted edit on the base branch
- **THEN** `audit` fails and names the file

#### Scenario: Uncommitted rename on the base branch
- **WHEN** a closed change is merged, and a frozen file is moved on the base branch, uncommitted, to a path in
  `freeze.allowed`
- **THEN** `audit` fails and names the old path

#### Scenario: Closed before this was recorded
- **WHEN** a record closed without that information is audited from another change's branch
- **THEN** `audit` exits 0, with a note that names the branch to check it from

Tested by: test/engine/govern.test.js "closed: later commit on the base branch", "closed: another change's branch", "closed: its own branch", "closed: uncommitted edit on the base branch", "closed: uncommitted rename on the base branch", "closed: older record"
