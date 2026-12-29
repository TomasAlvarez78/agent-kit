# Proposal

## Why

The time a record shows for a phase leaves out every visit that ended without completing it. A gate that waited 25
minutes and was rejected, and was then approved in 14 seconds, shows 14 seconds. The total by phase is too low exactly
in the changes that had rework, which are the ones worth looking at. The terminal board also shows events in UTC under
a header in local time, so the two can't be compared.

## What Changes

- The time and the iterations of a visit count towards the phase whichever way the change leaves it: completed or
  approved, as today, and also rejected, sent back by itself (`onFail`), or left by a lane change.
- `status` and the board show those totals with no change of their own: they already read them from the record.
- The terminal board shows the time of each event in local time, like its header and the web board.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `engine`: adds that a phase's time and iterations include the visits that didn't complete it.
- `board`: adds that every time it shows is local.

## Impact

- Changed: `engine/govern.mjs`, `engine/board.mjs`, and their tests in `test/engine/`.
- The format of the records doesn't change. No dependencies, messages or options are added.
- Packs get the fix when they sync their copy of the engine.
- Fixed rules of `AGENTS.md`: none is touched.

## Out of scope

- Correcting existing records: time that was already lost stays out of their totals. Their history still has it.
- Adding the time of the visit in progress to `status`. The board already does.
- The time between completing the last phase and closing the change, which belongs to no phase.
- Syncing the packs, and any change to their flows.
