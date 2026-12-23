# Design

## Context

See proposal.md for why. The engine is a set of modules with a `run(argv, { workflow })` for each command, and a pack
ships thin files that call it (`test/fixtures/demo-pack/` is one). A pack that is installed into other repositories
can't depend on the kit's folder, so it keeps a copy of `engine/` and `lib/`.

## Goals / Non-Goals

**Goals:**
- A new pack passes its tests before its author changes anything.
- Its author edits `workflow.json`, the agents and the skill, not the commands or the tests, for a flow of agent phases
  and gates.

**Non-Goals:**
- Updating the author's files of an existing pack when the template changes. Only the engine copy is updated.

## Decisions

### What a pack looks like

```text
<name>-agents/
  .claude/
    agents/<name>-writer.md, <name>-finisher.md
    skills/<name>-flow/
      SKILL.md                               the orchestrator
      workflow.json                          the flow
      govern.mjs, evidence.mjs, board.mjs    thin commands
      engine/, lib/                          the copy
  scripts/sync-engine.mjs
  test/pack.test.js, test/engine-copy.test.js
  package.json, README.md, .gitignore, .gitattributes
```

The flow, commands and engine are in one skill, so copying `.claude/` is the whole installation, and no skill imports
files of another. `.gitattributes` keeps `.mjs` files with LF, or the copy check would fail on a Windows checkout.

### The template folder

- `template/` is the pack with two changes: the name is written `__pack__`, in contents and in file names, and names
  that start with a dot are written `dot-` (`dot-claude`, `dot-gitignore`). Claude Code also loads the skills of nested
  `.claude/` folders, so a real `template/.claude/` would offer a broken skill to whoever works on the kit, and a
  nested `.gitignore` would act on the kit itself.
- `__pack__` instead of `{pack}`: braces are already used by the flow's path variables and the engine's messages.
- `new-pack` reads every file as text and writes it with the name in place. No template language: there is one value.
- Alternative: use `test/fixtures/demo-pack/` as the template. It exists to exercise every field of the engine, so it
  has far more than a new author needs, and the two would pull each other.

### Creating

1. Before writing, check the destination and the name: kebab-case, and then the template's flow with the name in place
   goes through `loadWorkflow`, so a name the format reserves (`skills`) is refused by the rule that already exists.
2. Copy the template.
3. Run the new pack's `scripts/sync-engine.mjs --kit <this kit>`. The copy is written by one script, whether the pack
   is new or old.
4. Print the next steps: `git init`, `npm test`, what to edit.

If step 3 fails, `new-pack` exits with its error and says which folder to delete before trying again. It doesn't
delete it by itself.

### The engine copy

- `sync-engine.mjs` takes the kit from `--kit`, else from `AGENT_KIT`, else `../agent-kit`. The copy test uses the last
  two. It reads files from the kit's `HEAD` with `git show`, not from its folder, so the header is always true. It
  warns when `engine/` or `lib/` have uncommitted changes.
- The first line of each file is `// agent-kit <commit> <path>`, plus a note not to edit it.
- All files are read before the old copy is replaced, so a failed read leaves the old copy as it was.
- The copy test compares the list and content of the files with the commit in their header. Without the kit it skips:
  a pack must be testable on a machine that doesn't have it.

### The flow

`draft` (agent) → `approve` (gate) → `finish` (agent), with `approve` returning to `draft`. It sets `sdd` to "none",
because no phase of it uses OpenSpec, and `language` to "en"; the rest are the defaults, so there is no ticket. The
README lists the variables an author will likely change, and points to the workflow-format spec.

Agents only leave evidence for the phase they are given. `finish` runs after the gate, so its agent makes no decisions
the person didn't see: it reports anything missing instead.

### The pack's tests

`pack.test.js` reads the pack's flow and follows `next` in a throwaway repository, writing passing evidence for what
it asks, approving gates as a made-up person, and closing. It isn't tied to phase names, so it keeps working when the
author changes the phases. It creates the files that phases require, and runs once per lane, without a ticket and with
the made-up ticket DEMO-1, by giving the repository its own `workflow.json`, without `hooks`, which only a pack may set.
The auditor `agy` is a CLI, so it needs no agent file. Check phases and the files a close looks
for depend on the project, so the README says to extend the test when adding them.

### The kit's tests of the template

`test/new-pack.test.js` creates packs in temporary folders and runs each pack's own tests as a child process. The
child must not get `NODE_TEST_CONTEXT`, or Node reports its tests to the parent and hides a failure. One created pack
is shared by the tests that only read it; those that change a pack copy it first. The tests of the default folder, of
an update and of uncommitted changes use a clone of the kit in a temporary folder, so nothing is written next to the
real one. The working copy's `bin/` and `template/` go over the clone, so the tests see code that isn't committed yet.

## Risks / Trade-offs

- [The skill's text can't be proved to work without a real AI] → The tests check that it covers every answer of `next`;
  the first real run is kittmux's pack, on a small change.
- [Packs made earlier don't get template fixes] → Accepted: a pack belongs to its author. Fixes in the engine do arrive,
  through the sync script.
- [The kit needs to be a git checkout to create a pack] → It is a local repository; `new-pack` says so if it isn't.
