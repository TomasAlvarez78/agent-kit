# Spec Delta

## Purpose

Moves a change through a pack's flow: one record per change, evidence that each phase leaves, decisions a person makes
at gates, returns, frozen code, closing and auditing. No model decides whether a change moves on.

## ADDED Requirements

### Requirement: Start a change
`start` SHALL create the record `<stateDir>/governance/<id>.json` in the first phase of the chosen lane. With `ticket`
true it SHALL require a ticket of the documented form, and the change name SHALL default to the ticket in lower case
and the branch after its first "/". A second `start` for the same id SHALL be refused. On a protected branch it SHALL
warn.

#### Scenario: With a ticket
- **WHEN** `start --ticket DEMO-1 --lane full` runs on the branch `DEMO-1/new-thing`
- **THEN** the record `DEMO-1.json` exists, its change name is `demo-1-new-thing`, and its phase is the lane's first

#### Scenario: Without a ticket
- **WHEN** a flow with `ticket` false runs `start --change add-thing --lane full`
- **THEN** the record `add-thing.json` exists and the output uses the key `id`

#### Scenario: Refusals and warnings
- **WHEN** `start` is given a ticket "12", an unknown lane, or an id that already has a record, or runs on `main`
- **THEN** the first three are refused with exit code 2, 2 and 1, and the last one starts with a warning

Tested by: test/engine/govern.test.js "start: with a ticket", "start: without a ticket", "start: refusals and warnings"

### Requirement: Next says who runs and what to leave
`next` SHALL say, for an agent phase, the agent, mode, steps, inputs (including the protected branches) and the
evidence files to leave; for a gate, the summary of the phases it covers and the commands to decide. It SHALL record,
once per entry into a phase, that the phase was delegated or the gate presented.

#### Scenario: Agent phase
- **WHEN** the current phase is an agent phase
- **THEN** `next` names its agent and the paths `<stateDir>/runs/<change>/<evidence>.json`

#### Scenario: Gate
- **WHEN** the current phase is a gate
- **THEN** `next` lists each covered agent with its evidence status, and says to run `approve` or `reject`

#### Scenario: Recorded once
- **WHEN** `next` runs twice in the same phase
- **THEN** the history has one `phase-delegated` (or `gate-presented`) event for that entry

Tested by: test/engine/govern.test.js "next: agent phase", "next: gate", "next: recorded once"

### Requirement: Complete needs fresh evidence
`complete <phase>` SHALL refuse, list every problem and record the refusal when the phase isn't current, is a gate, or
when an evidence file is missing, invalid, stale for its scope, `blocked`, or `fail` with a blocker that has no live
exception; or when a required file is missing. Otherwise it SHALL move to the next phase of the lane.

#### Scenario: Missing evidence
- **WHEN** an agent phase is completed without its evidence
- **THEN** it is refused with exit code 1, and the message names the missing file

#### Scenario: Stale evidence
- **WHEN** a file in the agent's scope changes after the evidence was written
- **THEN** completing the phase is refused, and the message names the changed file

#### Scenario: Fail covered by an exception
- **WHEN** the evidence is `fail` with one blocker, and `except --rule` covers it until a future date
- **THEN** the phase completes

Tested by: test/engine/govern.test.js "complete: missing evidence", "complete: stale evidence", "complete: fail covered by an exception"

### Requirement: Evidence that depends on the change or the profile
A phase's `evidenceIf.changed` SHALL require an agent's evidence when one of its files differs from the base branch,
ignoring a change of only the version. `evidenceIf.profile` SHALL require it when the profile value at the path is
true, or the default when it is absent.

#### Scenario: Changed file
- **WHEN** a watched file differs from the base branch in more than its version
- **THEN** that agent's evidence is required

#### Scenario: Version-only change
- **WHEN** a watched file differs from the base branch only in its version
- **THEN** that agent's evidence is not required

#### Scenario: Profile switch
- **WHEN** `evidenceIf.profile` names a path whose default is true and the profile doesn't have it
- **THEN** that agent's evidence is required

Tested by: test/engine/govern.test.js "evidence if: changed file", "evidence if: version-only change", "evidence if: profile switch"

### Requirement: Gates are decided by a person
`approve` and `reject` SHALL need `--by`, and SHALL refuse a name that is an agent of the flow. `approve` SHALL refuse
while an evidence of the phases in `summaryOf` is missing, stale or failed, and, in a lane with `requireConsumersAt` at
that gate, without `--consumers`.

#### Scenario: Stale evidence at a gate
- **WHEN** code covered by the gate's summary changes after its evidence, and `approve` runs
- **THEN** it is refused with exit code 1

#### Scenario: Agent as approver
- **WHEN** `approve --by` names an agent of the flow
- **THEN** it is refused, and the message says a person decides

#### Scenario: Consumers
- **WHEN** the lane has `requireConsumersAt` at this gate and `--consumers` is missing
- **THEN** `approve` is refused

Tested by: test/engine/govern.test.js "gates: stale evidence", "gates: agent as approver", "gates: consumers"

### Requirement: Rejections go back
`reject` SHALL go back to `--to`, or to the lane's resolved return for the phase. It SHALL refuse going forward or to a
phase outside the lane. Phases from the target on SHALL be pending again, keeping their accumulated time and visits.

#### Scenario: Default return in a short lane
- **WHEN** a gate whose declared return isn't in the lane is rejected
- **THEN** the change goes back to the nearest earlier phase of the lane, and that phase's visits count 2

Tested by: test/engine/govern.test.js "reject: default return in a short lane"

### Requirement: Code is frozen after a freezing gate
After a gate with `freezesCode` is approved, completing a phase with `checkFrozenSince` and running `audit` SHALL
report every file that changed since the approval, except files in `freeze.allowed` and `versionOnly` files whose only
change is the version. It SHALL still find changes after the branch is merged into the base branch.

#### Scenario: Version bump allowed
- **WHEN** only the version changes in a `versionOnly` file after the gate
- **THEN** the phase completes

#### Scenario: Other change refused
- **WHEN** another line of a `versionOnly` file, or the profile file, changes after the gate
- **THEN** completing the phase is refused, and the message names the file

#### Scenario: After a merge
- **WHEN** the change is merged into the base branch and a frozen file then changes
- **THEN** `audit` fails and names the file

Tested by: test/engine/govern.test.js "freeze: version bump allowed", "freeze: other change refused", "freeze: after a merge"

### Requirement: Lanes can be raised, and lowered only on purpose
`lane` SHALL move a change to a lane later in `laneOrder`, and to an earlier one only with `--allow-downgrade`. After a
change, the record SHALL be in the first phase of the new lane that wasn't completed.

#### Scenario: Raise and lower
- **WHEN** a change is moved up a lane, and then down without `--allow-downgrade`
- **THEN** the first works and records the change, and the second is refused

Tested by: test/engine/govern.test.js "lane: raise and lower"

### Requirement: Scope lists files no task mentions
`scope` SHALL list changed files that no task, design or proposal of the change mentions, by path, name or name without
extension, leaving out `scopeIgnore` and `ignore`. It SHALL exit 1 when there is any.

#### Scenario: Unmentioned file
- **WHEN** a file outside `scopeIgnore` changes and no task mentions it
- **THEN** `scope` exits 1 and lists it

Tested by: test/engine/govern.test.js "scope: unmentioned file"

### Requirement: Close checks the close
`close` SHALL work only when the lane has ended. In a lane in `close.exceptLanes` it SHALL close without checks.
Otherwise it SHALL require `close.evidence` without `fail` or `blocked`, every `close.check.exists` path and no
`close.check.absent` path.

#### Scenario: Closing
- **WHEN** the lane has ended, the close evidence passes, and the check paths hold
- **THEN** the record is closed

#### Scenario: Check not met
- **WHEN** a `close.check.absent` path still exists
- **THEN** `close` is refused and names the path

Tested by: test/engine/govern.test.js "close: closing", "close: check not met"

### Requirement: Audit checks the record
`audit` SHALL report a completed gate without an approval, evidence problems of completed agent phases (without
freshness and file checks once closed), frozen-file changes, phases outside the lane, and expired exceptions; and exit 1
when there is any.

#### Scenario: Clean after closing
- **WHEN** a change was closed after a full run
- **THEN** `audit` exits 0

Tested by: test/engine/govern.test.js "audit: clean after closing"

### Requirement: Evidence is stamped, written and kept
`evidence write` SHALL stamp the evidence with the hashes of its agent's scope, masking the version unless the agent is
`versionSensitive`, and SHALL move a previous evidence of the same agent into `history/`. `evidence verify` SHALL report
each evidence as valid or not, and fresh or stale.

#### Scenario: History
- **WHEN** an agent's evidence is written twice
- **THEN** the folder has the new one, and `history/` has the old one

#### Scenario: Version-sensitive agent
- **WHEN** only the version changes after two agents wrote evidence, one of them `versionSensitive`
- **THEN** `verify` reports only that one as stale

Tested by: test/engine/evidence.test.js "history", "version-sensitive agent"

### Requirement: Phases per task
With `unit` "task", the engine SHALL run the per-task group once per task of the change's `tasks.md` (one task when
there is none), and `next` SHALL show the current task with its test exception. A return to the group's id SHALL resume
at the first unchecked task.

#### Scenario: Two tasks
- **WHEN** `tasks.md` has two unchecked tasks and the group's phases complete twice
- **THEN** the second pass shows task 2, and after it the flow moves past the group

#### Scenario: Return to the group
- **WHEN** the gate after the group returns to it and task 1 is checked
- **THEN** the group starts again at task 2

Tested by: test/engine/govern.test.js "per task: two tasks", "per task: return to the group"

### Requirement: Retry limit
`next` SHALL say to ask a person when the current phase has more refused completions in a row than `maxRetries`.

#### Scenario: Over the limit
- **WHEN** `maxRetries` is 2 and completing the phase was refused 3 times since it was entered
- **THEN** `next` has `askPerson: true`

Tested by: test/engine/govern.test.js "retries: over the limit"

### Requirement: Messages in the flow's language
The engine SHALL show its messages in `es` or `en`, following `language`, and every message SHALL exist in both.

#### Scenario: Both languages
- **WHEN** the same refusal happens in an `es` flow and in an `en` flow
- **THEN** the texts differ, and both name the same file

#### Scenario: No missing text
- **WHEN** the message table is checked
- **THEN** every key has an `es` and an `en` text with the same placeholders

Tested by: test/engine/messages.test.js "both languages", "no missing text"
