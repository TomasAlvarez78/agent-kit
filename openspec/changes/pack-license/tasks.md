# Tasks

## 1. License in the pack

- [ ] 1.1 Copy the kit's `LICENSE` to `agent-kit-LICENSE.txt` in `template/scripts/sync-engine.mjs`, compare it in `template/test/engine-copy.test.js`, fix its line endings in `template/dot-gitattributes`, and update "Tested by". Correct the license sections of `template/README.md` and `README.md`. Verify with the new tests "license: new pack", "license: updated with the engine", "license: missing or changed" and "license: kit without one" in `test/new-pack.test.js`, which fail without the change

## Workflow follow-up

- `npm test` passes, and no existing test changes.
- Audit the change as `AGENTS.md` says before asking for the merge.
- Archive the change only after the user approves, then run `openspec validate --specs --strict`.
- Existing packs add the license in their own repositories, each with the user's OK.
