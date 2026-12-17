# A payday for each month, set when the salary comes

Owner's ask (17 Dec 2026): "I want each month to have a payday and the cycle begin the payday", "By default it's last
month but the user can update it", and on the early Christmas salary: "Keep 26 i will update it when I will get paid".

## What already works

The payday log already holds one day per month and carries it forward: a month with no entry of its own takes the
day of the month before. So "by default it's last month's payday" is today's rule, and nothing in storage changes.
Setup can already change the day from the next cycle (Move payday) or from this cycle (From this cycle, PR 108).
The 15 Dec Christmas salary stays early salary for the cycle from 26 Dec (PR 102), as the owner chose.

## What changes

One new action in Setup, under the payday field: **I got paid today**. It makes today the payday of today's month,
so that month's cycle starts today and later months follow it until changed again.

| Paid on | Cycle in force | Result | Log entry |
| --- | --- | --- | --- |
| 24 Jan (early) | 26 Dec – 25 Jan | 26 Dec – 23 Jan, then a new cycle from 24 Jan | `{2027-01, 24}` |
| 28 Jan (late) | 26 Jan – 25 Feb | the cycle before runs to 27 Jan; this one from 28 Jan | `{2027-01, 28}` |
| 26 Jan (on time) | 26 Jan – 25 Feb | nothing changes; it says so | none |

## Rule

- The month changed is always today's calendar month, and its cycle starts today. Earlier entries stay; later
  entries (a change still waiting) are dropped, as with today's payday changes.
- A confirm shows the dates before anything is saved: this cycle's new dates and the cycle before's.
- Not offered when the cycle that would get shorter or longer is closed: the confirm names it and says to reopen it
  first (Setup's closes list already has Reopen). Nothing reopens by itself.
- Not offered when today already starts a cycle.
- Not shown for calendar months (payday 1st): those accounts have no payday to move. Found while building: an older
  Setup test counts no buttons for such an account.
- The salary for that cycle is credited on its new first day (salaryDayFor reads the cycle's start). The early
  salary button (14-day window) stays for months where the owner would rather keep the usual payday.
- The payday field, Move payday and From this cycle stay as they are.

## Storage

No new field and no new meaning: an entry at today's month is already valid in the log, and older builds read it the
same way. No schema bump.

## Tests (first, failing)

- Early: 24 Jan with the cycle 26 Dec – 25 Jan: log ends `{2027-01, 24}`; 2026-12 runs 26 Dec – 23 Jan; 2027-01
  starts 24 Jan and is the cycle in force; February follows the 24th.
- Late: 28 Jan with the cycle 26 Jan – 25 Feb: 2026-12 runs 26 Dec – 27 Jan; 2027-01 starts 28 Jan.
- On time: 26 Jan gives no change and no button.
- A waiting change after today's month is dropped.
- The cycle before closed (late case) or this cycle closed (early case): not offered; the confirm names the cycle.
- A month with no period of its own (day 0, PR 103) becomes a normal month starting today.
- Salary credit lands on the new first day. Three time zones, as for the other payday tests.
- Screens: the button, the confirm's dates, the closed-cycle line, and the payday field showing the new day.

## Wording for the owner's word (drafts)

- Button: "I got paid today".
- Confirm: "Start a new cycle today, {date}? It runs {label}, and the cycle before runs {prevLabel}."
- On time: "Your cycle already starts today."
- Closed: "{prevLabel} is closed. Reopen it first to start a cycle today."

## Size

About 4 files: localData.ts (a check and a patch), SetupScreen.tsx, two test files. One PR, nothing merged without
the owner's yes.

## Not in this PR (for the improvements list)

- A list in Setup of each month's payday, past and next.
- The same button on Home, or on a salary entry dated today.
