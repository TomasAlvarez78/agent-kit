# Proposal

## Why

The engine runs any flow, but starting a pack still means writing by hand its commands, its copy of the engine, its
orchestrator skill, its agents and its tests. The next pack (kittmux's) should start from something that already works
and change data, not code.

## What Changes

- Add `new-pack <name> [--dir <folder>]`, which creates a pack in a folder of its own, by default `<name>-agents` next
  to the kit. It never writes into a folder that has something in it.
- Add the template it copies: a three-phase flow (agent, gate, agent) with no ticket, its three commands, its agents,
  the skill that runs the flow, and its own tests.
- The pack carries a copy of the engine, with the kit's commit in each file, the script that updates that copy, and a
  test that fails when the copy was changed.
- Everything a repository needs is in the pack's `.claude/` folder, so installing it is copying that folder.
- Explain in `README.md` how to create, change, install and update a pack.

## Capabilities

### New Capabilities
- `pack-template`: creating a pack, what a new pack can do from the start, and how its copy of the engine is kept.

### Modified Capabilities
None.

## Impact

- New: `bin/new-pack.mjs`, `template/`, their tests in `test/new-pack.test.js`. Changed: `README.md`.
- The engine, the workflow format and the existing packs don't change. No dependencies.
- Fixed rules of `AGENTS.md`: none is touched. The pack's skill and agents repeat them, and the engine still enforces its
  own.

## Out of scope

- An installer. Copying `.claude/` is enough for one pack.
- Generating agents for other CLIs: `targets` stays `["claude"]`.
- kittmux's pack, which is the next step and will be made with this template.
- Any change to the engine. If the template needs one, the work stops and the user is asked.
