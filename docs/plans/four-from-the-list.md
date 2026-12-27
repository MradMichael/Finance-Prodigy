# Four from the improvements list

Left on the owner's list since 20 to 26 Dec 2026. Owner, 26 Dec 2026: "Improve". Four pull requests, one behaviour each. Client
only: no server change, no schema change, and nothing already saved is rewritten. The wording is a draft for the owner's word.

## 1. A list of accounts that can't be read is kept

- The device keeps a list of its accounts, with the keys that open each one's data. A list that couldn't be read was taken for an
  empty one, so sign-in said "No account found ... sign up if this is your first time", and that sign-up replaced the list. The
  data was still there, and nothing could open it again (`unreadable-data.md` left this open).
- Whatever adds an account now keeps the old list first, under a key of its own. When it can't be kept, nothing is replaced.
  Changing your name or deleting an account no longer writes an empty list over it.
- One broken row no longer closes the other accounts: they open as before, and the row stays in the list as it is.
- Sign-in and account recovery say the list couldn't be read, in place of "No account found". A sign-up asks first.
- Signing in with a backup still works, and keeps the old list too.
- Delete account removes the kept list once no other account's data is left on the device.

Not covered: opening the old account from the kept list, which needs a list ESSA can read again.

Test: `lib/account-list-kept.test.ts`.

## 2. A Needs or Wants warning says what past cycles carried into it

- Home's warnings judge Needs and Wants against this cycle's budget plus what past cycles left unspent, or less what they
  overspent. The bar above shows this cycle's own budget, so the two could disagree with nothing to say why: "already used up"
  under a bar with room left.
- The warning now ends "That budget is $600: $900 for this cycle, less $300 overspent in past cycles." With nothing carried it
  stays as it was. Savings has said this since `laptop-test-small-fixes.md`.
- Words only: no figure and no warning changes.

Test: `components/FinancialDashboard.budget-carried.test.tsx`.

## 3. A payday change that's waiting can start from this cycle

- "Move payday" saves the change for the next cycle, and its day is then the one in the payday field. "From this cycle" shows
  only when a different day is typed, so it couldn't be reached any more without moving payday away and back.
- Under "Your payday moves to the 26th on 26/12/2026", Setup now offers "Start it from this cycle instead". It shows both
  cycles' dates and how many entries move, as the confirm does, and "From this cycle" saves it. While the cycle before is
  closed it says to reopen it first.
- Not offered when this cycle's own first day was picked, as "I got paid today" does before the usual payday comes back:
  starting the waiting day here would undo it.

Test: `components/waiting-payday-this-cycle.screens.test.tsx`.

## 4. An early salary can start the new cycle on the day it came

- "My salary came early" keeps the cycle as it is, and "I got paid today" starts a new one. Someone who tapped the first and
  wanted the second had to undo it and pick the day again.
- Under "Your salary came early, on 18/12/2026", Setup now offers "Start the new cycle that day". It shows both cycles' dates
  and how many entries move, and "Start it" saves.
- Only that cycle's first day moves. Later paydays stay as they are, a change still waiting included, and the salary stays in
  its balance from the same day.
- While the cycle before is closed it says to reopen it first. Not offered at calendar months, which have no payday to move.

Test: `components/early-salary-new-cycle.screens.test.tsx`.

# Two more, found on the way

Owner, 26 Dec 2026: "Yes, do both". Same way of working, one pull request each, stacked on the four.

## 5. Budget says what's left with past cycles counted

- Budget's bars count this cycle alone. Home's warnings count what past cycles left over or overspent. So Budget could say
  "$80 of headroom left" for Wants while Home said it was used up, or the other way round.
- Under each bar's line, a second one now says "Past cycles overspent $100, so the budget with them is $200: $20 over." Savings
  says the same of its target. With nothing carried there's no second line.
- The bars, their targets and their own lines stay as they are: they add up to this cycle's income.

Test: `components/screens/BudgetScreen.with-past.test.tsx`.

## 6. "I got paid today" with a payday early in the month

- With payday the 5th, a salary on 28 Dec counted as December's, 23 days late: the old cycle ran 5 Nov to 27 Dec (53 days)
  and the new one 28 Dec to 4 Jan (8 days).
- The salary now belongs to the nearer payday. 28 Dec is January's, a week early: the old cycle runs 5 to 27 Dec and the new
  one starts on the 28th. "Back to the 5th" runs it to 4 Feb, "keep the 28th" to 27 Jan.
- Setup still shows both cycles' dates before anything is saved. Cycles saved earlier stay as they are.
- Paydays late in the month don't change: with the 26th, 15 Dec is still early and 28 Jan is still late.

Test: `lib/payday-paid-early-month.test.ts`.

## 7. A second one-off goes back to the usual payday

Owner, 26 Dec 2026: "Yes, do both" (put the six live, and fix this one).

- "I got paid today, back to the 26th" on 18 Dec starts a cycle on the 18th. Paid early again on 24 Jan, Setup offered
  "back to the 18th" and saved the 18th as the payday, because it read the day of the cycle in force.
- Where the cycle in force has a first day of its own and later cycles go by another, the later one is the usual payday.
- Unchanged: "Keep the 18th" makes the 18th the usual payday; a payday change still waiting is dropped, as fix 1 of
  `payday-gaps.md` has it.

Tests: `lib/payday-one-off-again.test.ts`, and one in `components/payday-paid-today.screens.test.tsx`.
