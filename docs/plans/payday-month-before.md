# A cycle can start in the month before its own

Owner's pick (20 Dec 2026): "Plan storage change", after fix 3 of `docs/plans/payday-gaps.md` turned out not to fit
how paydays are saved. Plan only: nothing is built until the owner approves it.

## The gap

Each cycle is named by a month (its key, like 2026-12) and starts on a day of that same month. So one month can hold
only one cycle start. Moving from the 1st to a later day always leaves one long cycle:

- Move payday, 1st to 26th on 19 Dec: this cycle runs 1 Dec – 25 Jan (56 days).
- Starting this cycle on 26 Nov would need November to start two cycles (1 Nov and 26 Nov), which can't be saved.

## The change

A payday log entry can say that its cycles start in the month before their key. One new optional field:

```ts
type PaydayEntry = { fromKey: CycleKey; day: number; before?: true };
```

With `before`, key K starts on `day` of month K-1 (clamped to the month's length, as today). Entries without it mean
exactly what they mean today, so every saved log reads the same.

### What it allows

Payday the 1st, moving to the 26th on 19 Dec, with November entries:

| | Today | With this change |
| --- | --- | --- |
| From this cycle | not offered | 2026-11: 1 Nov – 25 Nov; 2026-12: 26 Nov – 25 Dec (entry `{2026-12, 26, before}`) |
| Move payday | 2026-12: 1 Dec – 25 Jan (56 days) | 2026-12: 1 Dec – 25 Dec; 2027-01: 26 Dec – 25 Jan (entry `{2027-01, 26, before}`) |

In both, the cycle you're in keeps its key (2026-12), so its closes, its income history and anything else saved under
that key stay put. Only entries from 26 to 30 Nov change cycle in the first row, and the screen says how many (as fix 2
already does).

### Rules

- Setup writes `before` only for a move to a later day that would otherwise make a cycle longer than 45 days or not
  be offered at all. Every other change writes entries as today.
- A new entry keeps the `before` of the entry in force when that keeps every cycle between 15 and 45 days long;
  otherwise it drops it. Tests pin each case.
- The "month with no period of its own" rule (day 0, PR 103) stays as it is.
- Closed cycles: as today, a change that would shorten or lengthen a closed cycle is not offered; the line says to
  reopen it first.
- "I got paid today" (fixes 1 and 2) keeps writing plain entries.

## Storage, schema and sync

- `before` is a storage format change, so the schema goes from 17 to 18.
- Migration 17 to 18 changes no data: it only raises the version (entries without `before` already mean the same).
- An older build that opens schema 18 data stops syncing and asks to update (the "newer backup" screen that exists
  today). So an old phone can't misread a flagged entry.
- Sync carries `paydayLog` whole, as now (`SETTING_FIELDS.payday`). The server stores encrypted data only: no server
  or database change.

## Rollback

- PR A (the reader) is safe to revert only while no saved log has a `before` entry, which holds until PR B ships.
- PR B (Setup writes it) can be reverted at any time: PR A stays, so flagged entries keep reading correctly.
- If a flagged entry ever has to go, the owner presses "Keep the 1st" or sets the day again in Setup, which writes a
  plain entry. No database step is needed.

## Two PRs, tests first

1. **PR A, reader and schema 18.** `period.ts` reads `before` in `cycleBounds`, `cycleKeyForDate`, `nextPeriodKey`
   and the labels; migration 17 to 18. Tests: every period function with a flagged log in three time zones; old logs
   give the same results as before (the existing payday tests unchanged); the 17-to-18 migration; an older build seeing
   schema 18 stops syncing. No screen change, no What's new line.
2. **PR B, Setup writes it.** `changePaydayPatch` and `paydayThisCycle` use `before` per the rules; the Setup lines
   name the new dates and how many entries move. Tests: the table above, the 15-to-45-day rule, a closed November, the
   owner's 27th-to-26th case unchanged, apply at once unchanged, a move from a flagged day back to an early one.
   What's new (2027-01-08, draft): "Moving your payday later now starts the cycle you're in from last month's date."

## Before each merge (owner's steps)

1. Press **Download my data** on each device you use ESSA on, and keep the files.
2. Say yes to a Neon branch copy of production (as on 16 Dec: the free plan keeps one snapshot, which holds the
   12 Dec copy). I make the copy only on your yes.

## Size and usage

About the size of PR 103, the biggest payday change so far: roughly 10 to 15 files across the two PRs, with every
payday test run in three time zones. I can't give an exact figure, but expect it to use a large share of a working
session.

## Fix 4 ("My salary came early" in Setup)

Fix 4 doesn't touch storage and is small (its What's new line moves to 2027-01-07). I suggest building it first, while you do the backup steps, so it isn't
held up by this larger change.

## Choices for the owner

1. Should Move payday also use the new field (first cycle 1 – 25 Dec instead of 1 Dec – 25 Jan)? I suggest yes.
2. Fix 4 first, or after this change.
3. The wording, when PR B is ready.
