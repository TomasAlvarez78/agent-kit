# Spec Delta

## ADDED Requirements

### Requirement: Times are local
Every time of day the board shows SHALL be in the local time zone of whoever looks at it, in the three modes.

#### Scenario: Terminal event in another time zone
- **WHEN** the terminal mode runs with `--once` in a time zone 5 hours and 30 minutes ahead of UTC
- **THEN** an event recorded at 10:00 UTC is shown as 15:30 of that zone, not as 10:00

Tested by: test/engine/board.test.js "terminal: local time"
