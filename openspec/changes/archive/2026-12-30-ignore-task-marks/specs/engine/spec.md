# Spec Delta

## ADDED Requirements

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
