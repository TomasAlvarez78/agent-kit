# board Specification

## Purpose

Shows where each change is in its flow, who works on it now, how long each phase took and what happened, without ever
writing to the records.

## Requirements

### Requirement: The board only reads
The board SHALL read the records, evidence and flow, and SHALL NOT write in `stateDir`, in any of its modes: web,
terminal and HTML snapshot. The three modes SHALL show the same view of each change.

#### Scenario: Snapshot leaves the state untouched
- **WHEN** the HTML snapshot is made for a repository with records
- **THEN** the files under `stateDir` are byte for byte the same as before

#### Scenario: Terminal once
- **WHEN** the terminal mode runs with `--once`
- **THEN** it prints one frame with the change's id and current phase, and exits 0

Tested by: test/engine/board.test.js "snapshot leaves the state untouched", "terminal once"

### Requirement: Names come from the flow
Every phase name, agent, and the closing step the board shows SHALL come from the flow: the close agent and mode, the
phases of each change's lane, and the phase names.

#### Scenario: A made-up flow
- **WHEN** the snapshot is made for a closing record of a flow with made-up phase and agent names
- **THEN** the snapshot shows those names and the close agent

Tested by: test/engine/board.test.js "a made-up flow"

### Requirement: Slow phases use the phase's limit
An agent phase SHALL be shown as slow after its `maxMinutes`, resolved against the profile, or after the `--slow`
default when the phase has none.

#### Scenario: Limit from the profile
- **WHEN** a phase has `maxMinutes` from a profile path set to 45, and another phase has none
- **THEN** the board's view gives the first a 45-minute limit and the second the default

Tested by: test/engine/board.test.js "limit from the profile"

### Requirement: Board text follows the flow's language
The board's labels SHALL be in `es` or `en`, following `language`.

#### Scenario: English board
- **WHEN** the snapshot is made for an `en` flow with an approved gate
- **THEN** it has the heading "Approvals" and not "Aprobaciones"

Tested by: test/engine/board.test.js "English board"

### Requirement: Times are local
Every time of day the board shows SHALL be in the local time zone of whoever looks at it, in the three modes.

#### Scenario: Terminal event in another time zone
- **WHEN** the terminal mode runs with `--once` in a time zone 5 hours and 30 minutes ahead of UTC
- **THEN** an event recorded at 10:00 UTC is shown as 15:30 of that zone, not as 10:00

Tested by: test/engine/board.test.js "terminal: local time"
