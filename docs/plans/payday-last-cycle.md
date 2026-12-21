# Change the day the last cycle started

Owner's ask (20 Dec 2026): "The cycle should be starting from 26 for the latest record because I was paid on 26".
Later that day he started a new cycle on 18 Dec with "I got paid today", so the cycle before now runs 27 Nov – 17 Dec,
and From this cycle can no longer reach it: it only moves the start of the cycle you're in. Owner's word on writing
this plan (21 Dec 2026): "Plan it".

One PR, tests first (RED before GREEN). No storage change: it writes payday log entries that schema 18 already reads
(plain, or with `before`), so no schema bump and no server change. Wording is drafted for the owner's word.

## What Setup shows

Under the payday buttons, a quiet button: "Change when your last cycle started". It shows only when the last cycle
can move at least one day.

Tapping it opens:
- "Your last cycle started on" with a day picker, set to its current first day.
- A preview, as the day changes: "It then runs 26 Nov – 17 Dec, and the cycle before runs 27 Oct – 25 Nov."
- When entries change cycle: "1 entry already logged moves into it." or "... moves into the cycle before."
- Save and Cancel. Nothing is saved before Save.

When the last cycle or the one before it is closed, the button opens one line instead: "27 Oct – 26 Nov is closed.
Reopen it first to change when your last cycle started." A close keeps the balances of its own last day, so the dates
around it can't move while it stands.

## Rules

- **The cycles that change.** Only the last cycle's first day, and so the cycle before's last day. The cycle you're in
  keeps its dates, and so does every cycle before those two.
- **The days it can take.** Up to 14 days either way from the last cycle's first day (the early salary window), and
  both the last cycle and the one before keep at least 15 days.
- **The entry written.** `{last cycle's key, day picked}`. It has `before` when the day picked is in the month before
  that key, as "I got paid today" writes it.
- **The cycle you're in is kept.** When the cycle you're in takes its day from an earlier entry, Save also writes an
  entry for it with the day and the `before` flag it has now, so its dates don't move. A change still waiting stays.
- **The salary.** It reaches the balance it's paid into on the last cycle's new first day (or the day it came early, as
  now). In the owner's case, 26 Nov instead of 27 Nov.

## The owner's case

On 21 Dec his log reads 27th from the start, 18th from December's cycle, and 26th from January's. Picking 26 Nov adds
`{2026-11, 26}`:
- 27 Oct – 25 Nov (was 27 Oct – 26 Nov)
- 26 Nov – 17 Dec (was 27 Nov – 17 Dec)
- 18 Dec – 25 Jan (unchanged), then the 26th.

## Tests (written first)

1. The owner's log on 21 Dec: picking 26 Nov writes `{2026-11, 26}`; the three cycles' dates above.
2. A payday with no entry for the cycle you're in (the 26th from the start, on 21 Dec): picking 24 Oct also writes
   `{2026-11, 26}`, and the cycle you're in stays 26 Nov – 25 Dec.
3. A day in the month before the key writes `before` (a last cycle keyed November that started 1 Nov, picked 30 Oct).
4. The range: 14 days either way and 15 days for both cycles; a day outside it saves nothing.
5. A closed last cycle, or a closed cycle before it: offered as closed; nothing saved.
6. Entries that change cycle are counted, deleted ones aren't.
7. The salary reaches its balance on the new first day.
8. Three time zones (UTC, Beirut, Los Angeles).
9. Screen: the button, the picker, the preview and the moved-entries line; Save writes the log; the closed line.

## What's new (2027-01-09, draft)

"Setup can now change the day your last cycle started, up to 14 days either way."

## Before merge

No schema change, so the usual download and Neon copy aren't required for this one. Owner's yes to merge, as always.

## Size

About the size of PR 138 (the paid-day picker): one library function, one Setup block, two test files.
