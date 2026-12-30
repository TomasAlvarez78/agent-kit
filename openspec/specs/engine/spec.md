# engine Specification

## Purpose

Moves a change through a pack's flow: one record per change, evidence that each phase leaves, decisions a person makes
at gates, returns, frozen code, closing and auditing. No model decides whether a change moves on.

## Requirements

### Requirement: Loading a project's flow
The engine SHALL use the pack's flow, replaced by `<project>/<stateDir>/workflow.json` when that file exists. The
replacement SHALL NOT set `hooks`; it SHALL be checked with the pack's `hooks`, which always apply. Profile values
SHALL be resolved against `<stateDir>/<profile>` and then checked as plain values, and `main` and `master` SHALL stay
protected whatever the profile says.

#### Scenario: Project override
- **WHEN** the project has its own `workflow.json` in `stateDir` with one more lane
- **THEN** `start` accepts that lane

#### Scenario: Override and hooks
- **WHEN** the project's `workflow.json` uses `freeze.versionOnly` without `hooks`, in a pack that has hooks
- **THEN** it loads with the pack's hooks, and the same file setting `hooks` makes every command fail

#### Scenario: Profile values
- **WHEN** the profile sets `git.protectedBranches` to ["release"] and the flow reads `protectedBranches` from it, and
  sets the base branch path to 42
- **THEN** the protected branches are `main`, `master` and `release`, and the bad base branch is reported

Tested by: test/engine/context.test.js "project override", "override and hooks", "profile values"

### Requirement: Start a change
`start` SHALL create the record `<stateDir>/governance/<id>.json` in the first phase of the chosen lane. With `ticket`
true the id SHALL be the ticket, and the change name SHALL default to the ticket in lower case plus the branch after
its first "/". Without a ticket, both SHALL be `--change`, or the slug of `--title`. A repeated id SHALL be refused,
and a protected branch SHALL give a warning.

#### Scenario: With a ticket
- **WHEN** `start --ticket DEMO-1 --lane full` runs on the branch `DEMO-1/new-thing`
- **THEN** the record `DEMO-1.json` exists, its change name is `demo-1-new-thing`, and its phase is the lane's first

#### Scenario: Without a ticket
- **WHEN** a flow with `ticket` false runs `start --change add-thing --lane full`, and then
  `start --title "Fix: the timeout" --lane fix`
- **THEN** the records `add-thing.json` and `fix-the-timeout.json` exist, and the output uses the key `id`

#### Scenario: Refusals and warnings
- **WHEN** `start` is given a ticket "12", an unknown lane, or an id that already has a record, or runs on `main`
- **THEN** the first two exit with code 2, the third with code 1, and the last one starts with a warning

Tested by: test/engine/govern.test.js "start: with a ticket", "start: without a ticket", "start: refusals and warnings"

### Requirement: Status shows the record
`status` SHALL show the id, lane, status, current phase and its name, the lane's phases, the change name, the branch,
the gate decisions, the number of exceptions, and minutes and iterations per phase.

#### Scenario: Status after a gate
- **WHEN** a gate was approved and `status --json` runs
- **THEN** the output lists the decision with who made it

Tested by: test/engine/govern.test.js "status: after a gate"

### Requirement: Next says who runs and what to leave
`next` SHALL say, for an agent phase, the agent, mode, steps, inputs (the lane's `inputs`, the ids, the base and
protected branches) and the evidence files to leave; for a gate, the summary of the phases it covers, the sign-offs it
needs, the test exceptions of every task, and the commands to decide. It SHALL record, once per entry into a phase,
that the phase was delegated or the gate presented.

#### Scenario: Agent phase
- **WHEN** the current phase is an agent phase of a lane with `inputs`
- **THEN** `next` names its agent, the lane's inputs, and the paths `<stateDir>/runs/<change>/<evidence>.json`

#### Scenario: Gate
- **WHEN** the current phase is a gate after a per-task group, and one task has `test: none`
- **THEN** `next` lists each covered agent with its evidence status, the task with its reason, and says to run
  `approve` or `reject`

#### Scenario: Recorded once
- **WHEN** `next` runs twice in the same phase
- **THEN** the history has one `phase-delegated` (or `gate-presented`) event for that entry

Tested by: test/engine/govern.test.js "next: agent phase", "next: gate", "next: recorded once"

### Requirement: Complete needs fresh evidence
`complete <phase>` SHALL refuse, list every problem and record the refusal when the phase isn't current, is a gate, or
when an evidence file is missing, invalid, stale for its scope, `blocked`, or `fail` with a blocker that has no live
exception; or when a required file is missing, unless the lane is in the phase's `filesExceptLanes`. With `preCheck`
"evidence-verify" it SHALL also refuse while any evidence of the change is invalid or stale. Otherwise it SHALL move to
the next phase of the lane.

#### Scenario: Missing evidence
- **WHEN** an agent phase is completed without its evidence
- **THEN** it is refused with exit code 1, and the message names the missing file

#### Scenario: Stale evidence
- **WHEN** a file in the agent's scope changes after the evidence was written
- **THEN** completing the phase is refused, and the message names the changed file

#### Scenario: Files except a lane
- **WHEN** a phase requires a file that is missing, in a lane listed in its `filesExceptLanes`
- **THEN** the phase completes

#### Scenario: Pre-check
- **WHEN** a phase with `preCheck` is completed while another phase's evidence is stale
- **THEN** it is refused, and the message names that evidence

Tested by: test/engine/govern.test.js "complete: missing evidence", "complete: stale evidence", "complete: files except a lane", "complete: pre-check"

### Requirement: Check phases run their commands
Completing a `check` phase SHALL run its `command`, or each of `checks` in order, in the project folder, and save the
exit codes and output as the evidence `<phase id>`. It SHALL complete only when every command exits 0.

#### Scenario: Failing check
- **WHEN** a check phase's command exits 1
- **THEN** the phase is not completed, the refusal is recorded, and the evidence has the output and exit code

#### Scenario: Passing check
- **WHEN** every command exits 0
- **THEN** the phase completes and its evidence is `pass`

Tested by: test/engine/govern.test.js "check: failing", "check: passing"

### Requirement: Exceptions are given by a person
`except --rule <id> --reason <text> --by <name>` SHALL record an exception, optionally limited to `--until` a date and
a `--scope`. `--by` SHALL be a person, not an agent of the flow. An exception covers a blocker with that id until its
date has passed.

#### Scenario: Fail covered by an exception
- **WHEN** the evidence is `fail` with one blocker, and `except` covers it until a future date
- **THEN** the phase completes

#### Scenario: Expired or given by an agent
- **WHEN** the exception's date has passed, or `except --by` names an agent of the flow
- **THEN** the blocker counts again, and the agent's exception is refused

Tested by: test/engine/govern.test.js "except: covers a blocker", "except: expired or given by an agent"

### Requirement: Evidence that depends on the change or the profile
A phase's `evidenceIf.changed` SHALL require an evidence when one of its files differs from the base branch, ignoring a
change of only the version. `evidenceIf.profile` SHALL require it when the profile value is true.

#### Scenario: Changed file
- **WHEN** a watched file differs from the base branch in more than its version
- **THEN** that evidence is required

#### Scenario: Version-only change
- **WHEN** a watched file differs from the base branch only in its version
- **THEN** that evidence is not required

#### Scenario: Profile switch
- **WHEN** `evidenceIf.profile` has a default of true and the profile doesn't have the path
- **THEN** that evidence is required

Tested by: test/engine/govern.test.js "evidence if: changed file", "evidence if: version-only change", "evidence if: profile switch"

### Requirement: Gates are decided by a person
`approve` and `reject` SHALL need `--by`, and SHALL refuse a name that is an agent of the flow: any `agent`,
`steps` entry, evidence name, the close agent or the auditor. `approve` SHALL refuse
while an evidence of the phases in `summaryOf` is missing, stale or failed, and while a sign-off of the lane for that
gate is missing (`--<name> <text>`).

#### Scenario: Stale evidence at a gate
- **WHEN** code covered by the gate's summary changes after its evidence, and `approve` runs
- **THEN** it is refused with exit code 1

#### Scenario: Agent as approver
- **WHEN** `approve --by` names an agent of the flow
- **THEN** it is refused, and the message says a person decides

#### Scenario: Sign-off
- **WHEN** the lane's `signoffs` asks for `consumers` at this gate and `--consumers` is missing
- **THEN** `approve` is refused, and with `--consumers "team A"` the gate records it

Tested by: test/engine/govern.test.js "gates: stale evidence", "gates: agent as approver", "gates: sign-off"

### Requirement: Rejections go back
`reject` SHALL go back to `--to`, or to the lane's resolved return for the phase. It SHALL refuse going forward or to a
phase outside the lane. Phases from the target on SHALL be pending again, keeping their accumulated time and visits.

#### Scenario: Default return in a short lane
- **WHEN** a gate whose declared return isn't in the lane is rejected
- **THEN** the change goes back to the nearest earlier phase of the lane, and that phase's visits count 2

#### Scenario: Going forward
- **WHEN** `reject --to` names a later phase
- **THEN** it is refused

Tested by: test/engine/govern.test.js "reject: default return in a short lane", "reject: going forward"

### Requirement: A failed phase can go back by itself
A phase with `onFail` "return" SHALL, when its completion is refused because its own evidence is `fail` (a KO), go
back to the lane's resolved return for it, record the KO, and clear the phases from the target on, as a rejection
does. Once its KO exceed `maxRetries`, it SHALL stay in the phase instead, so a person is asked. Without `onFail`, a
refused completion SHALL stay in the phase.

#### Scenario: Audit sends the task back
- **WHEN** an audit phase with `onFail` "return" and a return to the code phase is completed with `fail` evidence
- **THEN** the change is in the code phase, and the history has a KO for the audit phase

#### Scenario: Over the limit, it stays
- **WHEN** `maxRetries` is 2 and the audit phase gets its third KO in a row
- **THEN** the change stays in the audit phase, and `next` has `askPerson: true`

#### Scenario: Default stays
- **WHEN** a phase without `onFail` is completed with `fail` evidence
- **THEN** the change stays in that phase

Tested by: test/engine/govern.test.js "on fail: audit sends the task back", "on fail: over the limit, it stays", "on fail: default stays"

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

### Requirement: Lanes can be raised, and lowered only on purpose
`lane` SHALL move a change to a lane later in `laneOrder`, and to an earlier one only with `--allow-downgrade`. After a
change, the record SHALL be in the first phase of the new lane that wasn't completed.

#### Scenario: Raise and lower
- **WHEN** a change is moved up a lane, and then down without `--allow-downgrade`
- **THEN** the first works and records the change, and the second is refused

Tested by: test/engine/govern.test.js "lane: raise and lower"

### Requirement: Scope lists files no task mentions
With `sdd` "openspec", `scope` SHALL list changed files that the change's tasks, design or proposal don't mention, by
path, name or name without extension, leaving out `scopeIgnore`, `ignore`, and the change's own OpenSpec folder. It
SHALL exit 1 when there is any. With `sdd` "none" it SHALL be refused, as there is nothing to compare with.

#### Scenario: Unmentioned file
- **WHEN** a file outside `scopeIgnore` changes and no task mentions it
- **THEN** `scope` exits 1 and lists it

#### Scenario: Without SDD
- **WHEN** a flow with `sdd` "none" runs `scope`
- **THEN** it is refused, and the message says why

Tested by: test/engine/govern.test.js "scope: unmentioned file", "scope: without SDD"

### Requirement: Close checks the close
`close` SHALL work only when the lane has ended. In a lane in `close.exceptLanes` it SHALL close without checks.
Otherwise it SHALL require each `close.evidence` without `fail` or `blocked`, every `close.check.exists` path, and no
`close.check.absent` path.

#### Scenario: Closing
- **WHEN** the lane has ended, the close evidence passes, and the check paths hold
- **THEN** the record is closed

#### Scenario: Check not met or too early
- **WHEN** a `close.check.absent` path still exists, or the lane hasn't ended
- **THEN** `close` is refused and says why

Tested by: test/engine/govern.test.js "close: closing", "close: check not met or too early"

### Requirement: Audit checks the record
`audit` SHALL report a completed gate without an approval, evidence problems of completed agent phases (without
freshness and file checks once closed), frozen-file changes, phases outside the lane in the history, and expired
exceptions; and exit 1 when there is any.

#### Scenario: Clean after closing
- **WHEN** a change was closed after a full run
- **THEN** `audit` exits 0

#### Scenario: Problems found
- **WHEN** a completed phase's evidence file is deleted, and an exception has expired
- **THEN** `audit` exits 1 and reports both

Tested by: test/engine/govern.test.js "audit: clean after closing", "audit: problems found"

### Requirement: Evidence is stamped, written and kept
`evidence stamp` SHALL show the stamp of an agent's scope. `evidence write` (with `--task <id>` for per-task
evidence) SHALL stamp the evidence with the hashes
of its agent's scope, masking the version unless the agent is `versionSensitive`, and SHALL move a previous evidence of
the same agent into `history/` under a name that is unique and valid on every system. `evidence verify` SHALL report
each evidence as valid or not, and fresh or stale.

#### Scenario: Stamp
- **WHEN** `evidence stamp --agent dev` runs
- **THEN** it shows the scope's globs, the number of files and a hash

#### Scenario: History
- **WHEN** an agent's evidence is written three times within one second
- **THEN** the folder has the newest one, and `history/` has the two older ones, with no ":" in their names

#### Scenario: Version-sensitive agent
- **WHEN** only the version changes after two agents wrote evidence, one of them `versionSensitive`
- **THEN** `verify` reports only that one as stale

Tested by: test/engine/evidence.test.js "stamp", "history", "version-sensitive agent"

### Requirement: Phases per task
With `unit` "task", the engine SHALL run the per-task group once per task of `tasks.md` (one task without it), and
`next` SHALL show the current task. The group's evidence SHALL go in `runs/<change>/task-<id>/`, which `evidence
verify` also reads. An earlier task's
evidence SHALL be superseded: checked for presence and status, not freshness, while the latest task's is checked
fully. A return to the group's id SHALL resume at the first unchecked task.

#### Scenario: Two tasks
- **WHEN** `tasks.md` has two unchecked tasks and the group's phases complete for task 1
- **THEN** `next` shows task 2, and task 1's evidence doesn't complete task 2's phases

#### Scenario: Earlier task's evidence at the gate
- **WHEN** task 2 changed files in task 1's scope, and the gate after the group is approved
- **THEN** task 1's evidence doesn't block it, and task 2's evidence is checked for freshness

#### Scenario: Return to the group
- **WHEN** the gate after the group returns to it and task 1 is checked
- **THEN** the group starts again at task 2

Tested by: test/engine/govern.test.js "per task: two tasks", "per task: earlier task's evidence at the gate", "per task: return to the group"

### Requirement: Retry limit
A KO SHALL be a refused completion of a phase. When a phase has more KO in a row than `maxRetries` (counting since it
last completed, across returns), `next` SHALL say to ask a person.

#### Scenario: Over the limit
- **WHEN** `maxRetries` is 2 and completing the phase was refused 3 times since it last completed
- **THEN** `next` has `askPerson: true`, and after the phase completes the count starts again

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

### Requirement: Every visit counts in a phase's time
The minutes and iterations of a phase SHALL include every finished visit to it, whichever way the change left the
phase: completed, approved, rejected, sent back by itself, or left by a lane change. Each visit SHALL count once.
Leaving a phase without completing it SHALL NOT mark it as completed.

#### Scenario: Rejected gate
- **WHEN** a gate is rejected after 10 minutes, and is approved 5 minutes into its next visit
- **THEN** `status` shows 15 minutes for the gate

#### Scenario: Iterations of a rejected phase
- **WHEN** a phase is rejected after 2 iterations were recorded during the visit
- **THEN** `status` shows 2 iterations for that phase, which is pending

#### Scenario: Sent back by itself
- **WHEN** a phase with `onFail` "return" goes back 10 minutes after it was entered
- **THEN** `status` shows 10 minutes for that phase, which is pending

#### Scenario: Left by a lane change
- **WHEN** a lane change moves the change to another phase 10 minutes after the current one was entered
- **THEN** `status` shows 10 minutes for the phase that was left, which is pending

#### Scenario: Lane change that stays in the phase
- **WHEN** a lane change keeps the current phase, which is completed 10 minutes after it was entered
- **THEN** `status` shows 10 minutes for that phase

Tested by: test/engine/govern.test.js "metrics: rejected gate", "metrics: iterations of a rejected phase", "metrics: sent back by itself", "metrics: left by a lane change", "metrics: lane change that stays"

### Requirement: Task marks don't make evidence stale
Ticking or unticking tasks in the `tasks.md` of the evidence's change SHALL NOT make that evidence stale, whichever
agent wrote it. Any other edit to that file SHALL make stale the evidence whose scope includes it. In every other file,
marks SHALL count as content.

#### Scenario: Task ticked or unticked
- **WHEN** the only edits since the evidence was written tick one task of its change and untick another
- **THEN** `evidence verify` reports it as fresh

#### Scenario: Plan changed
- **WHEN** a task is added, removed or reworded after the evidence was written, whether or not marks changed too
- **THEN** `evidence verify` reports it as stale, and names `tasks.md`

#### Scenario: Marks in another file
- **WHEN** a task is ticked in the `tasks.md` of another change that is in the agent's scope
- **THEN** `evidence verify` reports the evidence as stale, and names that file

Tested by: test/engine/evidence.test.js "task marks: ticked and unticked", "task marks: plan changed", "task marks: another file"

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
