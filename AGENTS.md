# Working on agent-kit

agent-kit runs software changes through a fixed sequence of phases: agents do the work, scripts run the checks, and a
person approves at each gate. It has two parts:

- **the engine**: a state machine that reads a flow description, says which agent runs next and with what inputs,
  checks the evidence each phase leaves, records gate decisions, and shows it all on a board;
- **packs**: one per kind of project. A pack is a `workflow.json` plus its agents and skills. Each pack is created from
  a template (`new-pack <name>`), so packs share a shape and differ only in data.

What belongs to one kind of project (folder names, build tools, version files, who closes a change) goes in the pack's
`workflow.json`, never in the engine's code.

## Fixed rules

The engine enforces these in every pack. A pack can add gates and checks, but it can't remove any of these, and
`workflow.json` has no setting that turns one off:

- No agent approves a gate. Only a person does, by name.
- No push, `--force` or `reset --hard`.
- No commits on protected branches.
- Evidence is never deleted. A new run adds evidence next to the old one.

If a change needs to relax one of these, stop and ask.

## Code

- Node 24, ES modules, no build step and no dependencies. It runs on Windows, macOS and Linux: build paths with
  `node:path` and never assume `/` or a shell.
- `npm test` runs everything and must pass before a commit. Tests use stand-ins for AI tools, never real ones.
- Look at the code around, and write it the same way. Prefer less code, and don't add options nobody asked for.
- Comments say why, or what isn't obvious.

## Changes

What the kit does is written in `openspec/specs/`. Every change to what it does goes through
[OpenSpec](https://github.com/Fission-AI/OpenSpec), with the skills in `.agents/skills/openspec*` (linked from
`.claude/skills/`):

1. `openspec-propose` writes the change in `openspec/changes/<name>/`: why, the spec changes, the design and the tasks.
2. The proposal is audited, and the user approves it before any code is written.
3. `openspec-apply-change` works through the tasks: each task is one commit with its test, and is audited before the
   next one.
4. When the user approves, `openspec-archive-change` moves the spec changes into `openspec/specs/`.

Run `openspec` with `OPENSPEC_TELEMETRY=0`, and never `openspec feedback`.

## Audits

Claude writes the code; Antigravity (`agy`) only audits it, and answers OK, KO or INCONCLUSIVE with reasons.

- agy works on a throwaway copy made with `git archive`, never on this folder, and runs with `--mode plan --sandbox`.
  Never use `--dangerously-skip-permissions`.
- Send only what the audit needs: the diff, the test output, the change's files and this file.
- After two fixes that are still KO, or when Claude disagrees with a KO, ask the user.
- What was sent and what came back is kept in `agy-audit.local.md`.

Some packs are for private work. Nothing from a private pack is sent to agy or copied into another project, unless the
user has agreed to that case.

## Commits

[Conventional Commits](https://www.conventionalcommits.org) in English, one for each finished piece of work. The
repository is local only: push and merge only when the user asks. Files named `*.local.*` and the state folders under
`.agents/` are ignored by git.
