# Spec Delta

## ADDED Requirements

### Requirement: A pack carries the kit's license
A pack SHALL have the kit's license, word for word, in a file inside `.claude/` whose name says that it is
agent-kit's. The sync script SHALL take it from the same commit as the engine. The pack's tests SHALL fail when it is
missing or was changed, and SHALL skip that check together with the engine's when the kit isn't found.

#### Scenario: New pack
- **WHEN** a pack is created
- **THEN** its `.claude/` folder has the kit's license, and the pack has no other license file

#### Scenario: Updated with the engine
- **WHEN** the license changes in a new commit of the kit and the pack's sync script runs
- **THEN** the pack has the license of that commit

#### Scenario: Missing or changed
- **WHEN** the license file is deleted or edited in the pack
- **THEN** the pack's tests fail and name the file

#### Scenario: Kit without a license
- **WHEN** the sync script runs with a kit commit that has no license
- **THEN** it fails with a message that names the file, and the pack's copy stays as it was

Tested by: test/new-pack.test.js "license: new pack", "license: updated with the engine", "license: missing or changed", "license: kit without one"
