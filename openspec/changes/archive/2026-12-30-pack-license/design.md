# Design

## Context

See proposal.md for the motivation. The pack's sync script copies `engine/` and `lib/` from a commit of the kit into the
pack's skill, and a test compares the copy with that commit. Installing a pack copies only `.claude/`.

## Goals / Non-Goals

**Goals:**
- Whoever shares or installs a pack meets the license's condition without doing anything.

**Non-Goals:**
- Deciding the license of what the author writes.

## Decisions

- **The sync script copies it, not `new-pack`.** `new-pack` already runs that script, and this way the license follows
  the engine when it is updated.
  - Alternative: a copy in `template/`. It would be a second copy to keep the same as the kit's.
- **It goes in the skill's folder, next to `engine/` and `lib/`,** so it is installed with them.
  - Alternative: the root of the pack. It isn't copied when the pack is installed, and it would look like the license
    of the whole pack.
- **It is called `agent-kit-LICENSE.txt`.** A plain `LICENSE` there would seem to cover the author's flow and skill.
- **It has no first line with the commit,** unlike the engine's files: the license is kept word for word. The test
  compares it with the commit that the engine's files name.
- **The files that come from `template/` stay under Apache 2.0.** The README says so instead of giving them away. The
  owner can still allow any license for them later; taking that back would not be possible.

## Risks / Trade-offs

- [Git may change the line endings on Windows and break the comparison] → `.gitattributes` fixes them for this file, as
  it does for `*.mjs`.
- [A kit commit without a license can't be synced] → Everything is read before the old copy goes, so the pack stays as
  it was and the message names the file.
