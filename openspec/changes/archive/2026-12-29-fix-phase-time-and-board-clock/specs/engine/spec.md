# Spec Delta

## ADDED Requirements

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
