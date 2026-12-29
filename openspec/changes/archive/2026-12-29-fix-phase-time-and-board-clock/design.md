# Design

## Context

See proposal.md for the motivation. In `engine/govern.mjs`, `finishPhase` does two things: it adds the visit to the
phase's totals, and it moves the change forward. The other three ways out never call it: `reject` and the `onFail`
return go through `goBack`, and `lane` enters its target directly. Entering a phase again then replaces `enteredAt`,
and the earlier visit is lost.

The lane change decides where to go from `completedAt`, so a phase that was only left can't get one.

## Goals / Non-Goals

**Goals:**
- One place that adds a visit, used by every way out of a phase.

**Non-Goals:**
- Working out times from the history instead of the stored totals.

## Decisions

- **Split the sum out of `finishPhase`.** A small function adds the time since `enteredAt`, and the iterations since
  `iterationsAtEntry`, to the totals. `finishPhase` calls it and still sets `completedAt`. `goBack` calls it for the
  current phase before anything else, which covers `reject` and `onFail`. `lane` calls it only when the change really
  leaves its current phase: to another one, or because the new lane has ended.
  - Alternative: add the visit in `enterPhase`, for whatever phase was current. `finishPhase` also ends there, so
    completed visits would count twice unless a flag told them apart.
  - Alternative: compute totals from the history. It would also correct old records, but `status` and the board would
    need the same calculation, and iterations aren't in the history.
- **`completedAt` stays null for a phase that was only left.** The board keeps showing it as pending, now with its time,
  and a lane change still finds it as work to do.
- **The terminal formats events with `toLocaleTimeString`,** with two-digit hour and minute, as the web board does. The
  header already uses the same function, so both follow the machine's zone and locale.
- **Tests move the clock by editing the record.** They set `enteredAt` back by 10 minutes instead of waiting. The board
  test sets `TZ` to a zone with a half-hour offset, so the check can't pass by chance on a machine in UTC.

## Risks / Trade-offs

- [Phases with rejections show more minutes than before, so old and new records don't compare] → It is the correction
  itself. Records in progress count from the first visit left after the update.
- [A person's waiting time at a rejected gate now counts for that gate] → It already counts when the gate is approved.
- [A 12-hour locale makes the event's time a little longer] → The line has no fixed columns.
