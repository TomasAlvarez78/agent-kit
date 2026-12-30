# Proposal

## Why

agent-kit is under the Apache License 2.0, which asks whoever shares a copy to include the license. A pack holds a copy
of the engine but not the license, so today each author has to remember to add it. Installing a pack copies only its
`.claude/` folder, and the license is lost there too.

## What Changes

- A new pack has the kit's license next to its copy of the engine, as `agent-kit-LICENSE.txt`, inside `.claude/`.
- The pack's sync script updates it together with the engine, from the same commit.
- The pack's tests fail when that file is missing or was changed.
- The pack's README says which files come from agent-kit and stay under Apache 2.0, and which ones the author licenses.
  Today it says that everything except the engine is the author's, but the scripts and tests come from the kit too.
- The kit's README says the same about packs, and names the OpenSpec skills exactly (`.agents/skills/openspec*`).

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `pack-template`: a pack carries the license of the engine it copies.

## Impact

- Changed: `template/scripts/sync-engine.mjs`, `template/test/engine-copy.test.js`, `template/dot-gitattributes`,
  `template/README.md`, `README.md` and `test/new-pack.test.js`.
- `new-pack` itself doesn't change: it already runs the pack's sync script.
- A pack can't be synced from a kit commit older than the license.
- No options or dependencies are added.
- Fixed rules of `AGENTS.md`: none is touched.

## Out of scope

- Choosing a license for the author's own files, or a `license` field in the pack's `package.json`.
- Packs that already exist: later changes to the template don't reach them, so each one adds this in its repository.
- License notices in the files of `template/`.
