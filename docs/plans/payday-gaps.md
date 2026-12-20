# Four payday gaps from the cloud check

Owner's ask (19 Dec 2026): "Kindly check on my laptop that the change of salary paid works and if I want to make an
exceptional change of salary payment is easy", then "Check it in the cloud". The check ran Setup on main 10896e6 with
made-up data and dates. Payday changes, From this cycle, apply at once, "I got paid today" and the early salary all
work. It found four gaps. Owner's word on this plan (20 Dec 2026): "Write the plan".

Each fix is its own PR, tests first (RED before GREEN), in the order below, each merged before the next. No storage
change: every fix writes entries the payday log and `salaryArrivals` already hold, which older builds read the same way.
No schema bump, no server change. Wording is drafted for the owner's word.

## Fix 1: "I got paid today" can be a one-off

**Gap.** On 15 Dec with payday the 26th, "I got paid today" starts a cycle 15 Dec – 14 Jan and moves every later
payday to the 15th. Going back takes a second change (type 26, Move payday), which then runs 15 Dec – 25 Jan.

**Why it works this way.** The owner chose on 17 Dec that each month takes last month's payday unless changed ("By
default it's last month but the user can update it"). So this fix changes a rule he approved, and its default is his
choice (see Choices).

**Change.** The confirm gets two buttons:
- "Start it, back to the {usual}th next month": log gets `{this month, today}` and `{next month, usual day}`. On
  15 Dec: this cycle 15 Dec – 25 Jan, next from 26 Jan. The cycle before runs 26 Nov – 14 Dec.
- "Start it, keep the {today}th": as today.
- The confirm says the dates for both before anything is saved.

**Tests.** 15 Dec, payday 26: one-off log and the three cycles' dates; keep gives today's result; payday field shows
the usual day after a one-off; a waiting change is dropped as today; closed cycle before still blocks; next month with
no period of its own (day 0) stays correct; three time zones; screen shows both buttons and dates.

**What's new (2027-01-05, draft).** "I got paid today" can be a one-off, so your payday goes back to its usual day next month.

## Fix 2: say the day you were paid, up to 14 days back

**Gap.** "I got paid today" only takes today. Logging on 19 Dec a salary that came on the 15th, the button would
start the cycle on the 19th. Typing 15 in the payday field only offers Move payday: 26 Nov – 14 Jan, 50 days.

**Change.** The confirm gets a day picker, today by default, from the day after the cycle in force starts up to today,
at most 14 days back (the early salary window). The same rules as today apply to the day picked: the cycle before
must not be closed, and the dates show before saving. The confirm also says how many entries move into the new cycle
("3 entries from 15 to 18 Dec move into this cycle"). Fix 1's two buttons apply to the day picked.

**Tests.** 19 Dec, picked 15 Dec: cycle 15 Dec – 14 Jan (or – 25 Jan with Fix 1's one-off); entries dated 15 – 18 Dec
counted in the new cycle and named in the count; days outside the range not offered; today stays the default and
gives today's result; closed cycle before blocks; three time zones; screen shows the picker and the count.

**What's new (2027-01-06, draft).** Paid a few days ago? "I got paid today" lets you pick the day your salary came.

## Fix 3: a later payday can start the cycle you're in, for older accounts

**Gap.** An account with entries before this cycle, on payday the 1st, moving to the 26th on 19 Dec only gets Move
payday: 1 Dec – 25 Jan, 56 days. "From this cycle" isn't offered because the 26th hasn't come this month, and apply at
once (PR 136) only covers accounts with nothing logged before.

**Change.** Offer "From this cycle" here too, starting the cycle in force on the new day last month: 26 Nov – 25 Dec,
and the cycle before runs 1 Nov – 25 Nov. Entries from 26 to 30 Nov move into this cycle, so the line says how many
("2 entries from 26 to 30 Nov move into this cycle"). Not offered when the cycle before is closed: the line says to
reopen it first, as today. Move payday stays the first button.

**Tests.** 19 Dec, payday 1 to 26 with November entries: offered, dates and count right, log `{2026-11, 26}`; November
closed: shown as closed, not offered; the 27th to 26th case (his) unchanged; apply at once unchanged for new accounts;
a payday already passed this month unchanged; three time zones; screen line and button.

**What's new (2027-01-07, draft).** Moving your payday later can start the cycle you're in from last month's date.

## Fix 4: "My salary came early" in Setup

**Gap.** "My salary came early" (PR 102) keeps the cycle as it is and counts the salary from payday, which is what the
owner chose for the 15 Dec Christmas salary. It only shows in Add entry, after picking Income and typing an amount
close to the salary with "Salary paid into" set, right under a hint that says to log only extra income there.

**Change.** In Setup, under the payday field, when the next payday is 1 to 14 days away and "Salary paid into" is set:
a "My salary came early" button with the same day picker as Fix 2 (today by default, back to 14 days before payday).
It saves the same `salaryArrivals` entry as Add entry and shows the same "Not early" undo. Without "Salary paid into",
the line says to set it first. Add entry keeps its button.

**Tests.** 15 Dec, payday 26, Salary paid into set: button shown, saves `{2026-12, 2026-12-15}`, balance credited from
15 Dec, cycle unchanged, Not early undoes it; outside the window: not shown; without Salary paid into: the hint
instead; three time zones.

**What's new (2027-01-08, draft).** "My salary came early" is now in Setup too, beside your payday.

## Two buttons side by side

After Fix 4, Setup can show "I got paid today" and "My salary came early" together. Each gets one line under it so
the difference is plain:
- I got paid today: "Your new cycle starts that day."
- My salary came early: "Your cycle stays as it is; the money shows from that day."

## Choices for the owner

1. Fix 1's default button: one-off ("back to the 26th next month") or keep the new day. I suggest one-off first,
   since an early or late salary is usually a one-off, but it reverses his 17 Dec default.
2. Fix 3 shortens the cycle before (1 Nov – 25 Nov) and moves its last entries into this cycle, as From this cycle
   already does for the 27th to 26th. Offer it, or keep the 56-day cycle.
3. All wording above.

## Size

About 4 files each (localData.ts, SetupScreen.tsx, whatsNew.ts, tests). Four PRs, one at a time.
