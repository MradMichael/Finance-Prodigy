# Payday change in the cycle you're in

Owner's ask (14 Dec 2026): "I was paid on 26 Nov not 27 so I want to update the current cycle not the upcoming one".

## What changes

Today a payday change only applies from the next cycle that hasn't started (PR 2). Setup's confirm will offer a
second choice when the new day can start the cycle you're in:

| Choice | Payday 27th → 26th, on 14 Dec | Log entry |
| --- | --- | --- |
| From the next cycle (today's rule) | 27 Nov – 25 Dec, then from 26 Dec | `{2026-12, 26}` |
| From this cycle (new) | 26 Nov – 25 Dec, and the cycle before ends 25 Nov | `{2026-11, 26}` |

## Rule

- "From this cycle" is offered only when the cycle in force would start on the new day in its own first month, that
  day is today or earlier, and it is after the previous cycle's start. Otherwise only today's choice shows.
- The entry is written at the current cycle's key; any waiting change after it is replaced. Changing back works as
  today (the entry is removed when the day in force already matches).
- Only the cycle before this one changes length (by the days moved). Older cycles keep their dates.
- If the cycle before this one is closed, its close pins balances on its old last day, so "From this cycle" stays
  off and the confirm says to reopen that cycle first (Setup's closes list already has Reopen). Nothing reopens by
  itself.
- The salary credit for this cycle moves to the new first day (salaryDayFor reads the cycle's start), which is what
  the owner wants: paid on 26 Nov.

## Storage

No new field and no new meaning: an entry at the current key is already valid in the log (older builds read it the
same way). No schema bump.

## Order

Builds on draft PR 103 (same function, changePaydayPatch). PR 103 merges first, then this one, one behaviour per PR.

## Tests (first, failing)

- 27th → 26th on 14 Dec, this cycle: log `[{1970-01,27},{2026-11,26}]`; 2026-11 runs 26 Nov – 25 Dec; 2026-10 runs
  27 Oct – 25 Nov; 2026-09 unchanged; today stays in 2026-11.
- A waiting `{2026-12,26}` is replaced by `{2026-11,26}`.
- Not offered: a day after today in this month's start (e.g. 30th on 14 Dec), a day at or before the previous start,
  the day already in force.
- Previous cycle closed: not offered; the confirm names the cycle to reopen.
- Salary credit for 2026-11 lands on 26 Nov; an early salary on 15 Dec still counts for the cycle from 26 Dec.
- Screens: both buttons, the dates each states, and the closed-cycle line.

## Wording for the owner's word (drafts)

- Buttons: "From this cycle (26 Nov – 25 Dec)" and "From the next cycle (26 Dec)".
- Closed: "27 Oct – 26 Nov is closed. Reopen it first to start this cycle on 26 Nov."

## Size

About 4 files: localData.ts (patch and a check), SetupScreen.tsx, two test files.
