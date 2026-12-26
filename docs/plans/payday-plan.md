# Payday plan (a card on Home)

Owner's pick (22 Dec 2026): "Build Payday plan", from the six ideas sent on 21 Dec ("on payday, see where the salary
goes: bills due, savings, then what's left per day").

## What it is

A card on Home, above the encouragements, for the first 7 days of each pay cycle (payday included). It says where this
cycle's salary goes, in dollars:

- **Salary**: this cycle's income (Home's Income).
- **Spent so far**: Needs and Wants logged this cycle, shown once there is some.
- **Saved so far**: Savings logged this cycle, shown once there is some (docs/plans/payday-plan-saved.md).
- **Bills still due**: recurring bills dated before the next payday, overdue ones included, with the first three named, each once
  (a weekly bill as "Gym (5 times)").
  Every one before payday, from `lib/billsBeforePayday.ts` (docs/plans/bills-before-payday.md); until 23 Dec 2026 this
  read Renewing soon's rows, which stop 7 days ahead.
- **Still to save**: Budget's savings target for the cycle, less what's already saved this cycle and the Savings
  bills still due (docs/plans/payday-plan-savings-bill.md), never below 0.
- **Left to spend**: salary minus the lines above, and **a day**: that over the days left in the cycle, today
  included. When it's below 0 the card says by how much the plan is short, and shows no figure a day.

"Got it" hides the card for the rest of this cycle on this device (one key in the browser's storage beside the data,
like What's new). It shows again on the next payday.

## Rules

- No income set: no card.
- Lira bills at the current rate, like Renewing soon.
- The days come from the cycle's own dates (the payday log), so a moved payday moves them too.

## Storage

None in the data: no schema change, no backup change. The "Got it" key is per device.

## Tests (first, failing)

- lib/paydayPlan.test.ts: each line, still to save floored at 0, left to spend and a day, short of money, the first
  seven days only, no income, the three bills named.
- components/overview/PaydayPlan.test.tsx: shown on payday with the lines; not shown on day 8; Got it hides it for the
  cycle and the next cycle shows it again; Home mounts it.

## Wording (drafts for the owner's word)

"Payday plan", "Salary", "Spent so far", "Bills still due", "Still to save", "Left to spend", "a day", "Your plan is
$X short this cycle.", "Got it", and the What's new line "New: on payday, Home shows a Payday plan: bills, savings and
what's left to spend each day."

## Size

One PR: lib/paydayPlan.ts, components/overview/PaydayPlan.tsx, one line in FinancialDashboard, What's new, two test files.
