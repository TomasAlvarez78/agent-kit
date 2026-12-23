# Tasks

## 1. A pack that runs

- [x] 1.1 Add `bin/new-pack.mjs` and the first part of `template/`: the flow, the three commands, `scripts/sync-engine.mjs`, `package.json`, `.gitignore` and `.gitattributes`. Verify with the "create: default folder", "refuse", "install", "copy: update" and "copy: uncommitted changes in the kit" tests in `test/new-pack.test.js`
- [x] 1.2 Add the agents and the skill to the template. Verify with the "create: new pack" and "skill" tests

## 2. A pack that tests itself

- [x] 2.1 Add the pack's own tests to the template: the walk through every lane, the agents' files and the copy check. Verify with the "pack tests", "copy: changed by hand" and "copy: kit not found" tests, which run them in a created pack

## 3. Docs

- [x] 3.1 Add the pack's `README.md` to the template, and explain in the kit's `README.md` how to create, change, install and update a pack. Verify that the commands of both run as written, on a pack created for it

## Workflow follow-up

- Audit each task with agy, sending only the diff, the test output, the change's files and `AGENTS.md`.
- Archive the change only after the user approves, then run `openspec validate --specs --strict`.
