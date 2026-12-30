# Design

## Context

See proposal.md for the motivation. A freezing gate stores a hash of each changed file. `audit` hashes the files again
from the working tree, and also takes every other file that differs from the base branch. It does this for closed
changes too, so it reads today's work as if it belonged to them.

The check after closing isn't useless: a change is often closed before its branch is merged, and an edit in between
would reach the base branch without a review. The record already has the change's branch.

## Goals / Non-Goals

**Goals:**
- Keep finding edits made between closing and merging.
- Give the same answer about the state at closing, whenever it is asked.

**Non-Goals:**
- Finding out from the git history which change each commit belongs to.

## Decisions

- **`close` stores the result, not another snapshot.** It runs the freeze check that `audit` has, and keeps the phase
  and path of each file. The message is written when it is shown, in the flow's language.
  - Alternative: compare with the commit at closing. The archive is usually not committed yet when the change is closed,
    and the commit may be gone after a squash.
- **`close` doesn't refuse.** The lane has ended, so there is no phase to go back to, and a merge that came first could
  leave a change that can never be closed. The person sees the list at that moment, and `audit` keeps failing.
- **After closing, the branch decides what is checked.**
  - Its own branch: everything, as today.
  - A protected branch or the base branch: only files that differ from `HEAD` or are untracked. Nobody works there, so
    an edit isn't another change's work, while a commit normally is.
  - Any other branch: only what `close` recorded.
  - Alternative: never look at the working tree after closing. Simpler, but an edit before the merge would go unnoticed.
- **`close` also keeps the evidence that `evidenceIf` asked for.** Asking again later reads another change's files or a
  newer profile. After a merge nothing differs from the base branch, so evidence that is there and passes is kept too.
  - Alternative: record it when each phase completes. It would miss evidence that a later gate asked for.
- **Records without the fields get a note** when the branch says nothing about them. Failing would keep the false alarms,
  and staying silent would claim a check that wasn't made. Their own branch still checks them.

## Risks / Trade-offs

- [An edit committed on the change's branch after closing and then merged isn't reported from the base branch] → `audit`
  on the change's branch reports it. Run it before the merge.
- [Work continued on the branch of a closed change still makes its audit fail] → Intended: new work goes on its own
  branch.
- [A change closed with an edited frozen file fails its audit for good] → It is a fact about that change. The person can
  restore the file before closing it.
