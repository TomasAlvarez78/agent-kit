# pack-template Specification

## Purpose

Creates a workflow pack that already works: its flow, commands, agents, skill, tests and a copy of the engine. A pack
author then changes data to describe their own flow.

## Requirements

### Requirement: Create a pack
`new-pack <name>` SHALL create a pack in the folder given with `--dir`, or in `<name>-agents` next to the kit. The
name SHALL be used for the pack's flow, skill, agents and state folder, and no placeholder SHALL be left in the pack.
It SHALL say what to do next, and SHALL NOT run `git init` or make commits.

#### Scenario: New pack
- **WHEN** `new-pack demo --dir <empty or missing folder>` runs
- **THEN** the folder has a flow named `demo`, a skill `demo-flow`, agents whose names start with `demo-`, and
  records and evidence go in `.agents/demo`

#### Scenario: Default folder
- **WHEN** `new-pack demo` runs without `--dir`
- **THEN** the pack is created in `demo-agents`, next to the kit's folder

Tested by: test/new-pack.test.js "create: new pack", "create: default folder"

### Requirement: Creating never overwrites
`new-pack` SHALL refuse, with exit code 2 and without writing anything, a missing name, one that isn't kebab-case or
that the workflow format doesn't accept, and a destination that is a file or a folder with something in it.

#### Scenario: Folder in use
- **WHEN** the destination folder already has a file
- **THEN** it is refused, the message names the folder, and the folder is as it was

#### Scenario: Bad name
- **WHEN** the name is missing, or is `Demo Pack`
- **THEN** it is refused, the message shows how to call it, and no folder is created

#### Scenario: Reserved name
- **WHEN** the name is `skills`, which would put the state folder over `.agents/skills`
- **THEN** it is refused with the workflow format's reason, and no folder is created

Tested by: test/new-pack.test.js "refuse: folder in use", "refuse: bad name", "refuse: reserved name"

### Requirement: A new pack works as created
A new pack's own tests SHALL pass without changes, using only the pack's files. They SHALL take a change from start to
close in every lane of the pack's flow, without a ticket and with one, and check that every agent the flow names has
its file, except an auditor that is another CLI.

#### Scenario: Tests of a new pack
- **WHEN** the tests of a newly created pack run
- **THEN** they all pass, and no AI tool is started

#### Scenario: An agent without its file
- **WHEN** the flow names an agent that has no file in the pack
- **THEN** the pack's tests fail and name that agent

Tested by: test/new-pack.test.js "pack tests: pass as created", "pack tests: agent without its file"

### Requirement: The pack installs by copying one folder
The pack's `.claude/` folder SHALL hold all that a repository needs to run the flow. Its commands SHALL work from any
repository it is copied to, without the kit and without the rest of the pack.

#### Scenario: Copied into a repository
- **WHEN** only the pack's `.claude/` folder is copied into another git repository
- **THEN** a change can be started, completed, approved, closed and shown on the board there

Tested by: test/new-pack.test.js "install: copied into a repository"

### Requirement: The skill runs the flow
The pack's skill SHALL tell the orchestrator to do what `next` says until the change is closed: hand agent phases to
their agent, one step at a time when there are steps; run the pre-check first; run check phases; present a gate's
summary, sign-offs and test exceptions and wait for a person's decision; stop and ask when `next` asks for a person;
and run the close.

#### Scenario: Every answer of next is covered
- **WHEN** a pack is created
- **THEN** its skill has an instruction for each kind of phase, for closing, and for `steps`, `preCheck`, `task`,
  `signoffs`, `testExceptions` and `askPerson`

#### Scenario: Gates
- **WHEN** the orchestrator reaches a gate
- **THEN** the skill tells it to wait for an explicit decision and record it with that person's name

Tested by: test/new-pack.test.js "skill: covers every answer of next", "skill: only a person approves"

### Requirement: Agents get the fixed rules
The skill and every agent of a new pack SHALL have the kit's fixed rules: only a person approves a gate, by name; no
push, `--force` or `reset --hard`; no commits on protected branches; evidence is never deleted.

#### Scenario: Fixed rules
- **WHEN** a pack is created
- **THEN** its skill and each of its agents have the four fixed rules

Tested by: test/new-pack.test.js "skill: fixed rules"

### Requirement: The engine copy is known and checked
Each engine file in a pack SHALL say which commit of the kit it comes from, and SHALL be what that commit has, even
when the kit has uncommitted changes. The pack's tests SHALL fail when a copied file was changed, added or removed, and
SHALL skip that check, saying why, when the kit isn't found.

#### Scenario: Changed by hand
- **WHEN** a copied engine file is edited, or one is added or removed
- **THEN** the pack's tests fail and name the file or its folder

#### Scenario: Kit not found
- **WHEN** the pack's tests run where the kit isn't available
- **THEN** the copy check is skipped with the folder it looked in, and the other tests run

#### Scenario: Update
- **WHEN** the kit has a new commit and the pack's sync script runs
- **THEN** every copied file names the new commit and has its content, and files the kit no longer has are gone

#### Scenario: Uncommitted changes in the kit
- **WHEN** the engine has uncommitted changes and the sync script runs
- **THEN** it warns, and copies what the commit has

Tested by: test/new-pack.test.js "copy: changed by hand", "copy: kit not found", "copy: update", "copy: uncommitted changes in the kit"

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
