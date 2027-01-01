# The budget warning counts a debt payment still due

Left open by [bills-not-daily](bills-not-daily.md). Owner, 31 Dec 2026: "Fix the three figures".

## What's wrong

Home's budget forecast is day-to-day spending spread over the cycle, plus the bills paid, plus the bills still due. A debt's
minimum counts only once it's paid. With a $1,000 Needs budget, $250 of groceries by day 10 and a $300 car loan payment to
come, the forecast says $775 and no warning shows. Paying the loan then brings "you'll exceed it by ~$75".

## The change

The forecast adds the minimum still due on each debt this cycle, so paying it doesn't move the figure. The list is the
Payday plan's and Left per day's own (`lib/debtPaymentsDue.ts`): less what's already paid this cycle, never more than what's
owed, a debt that's also a recurring bill left to that bill, lira at today's rate.

**Which budget it's in.** A debt has no type of its own, so it follows the last payment made on it, in any cycle:

- Needs or Wants: that budget.
- Savings, or "Paying off a card": neither, since such a payment doesn't use up Needs or Wants.
- No payment yet: Needs, the type Pay on a debt starts on. For a card, Pay asks instead of starting on one, so a card
  counts in neither until its first payment.

**The words.** "At this rate, with $300 of debt payments still due, you'll exceed it by ~$75." With both: "with $200 of bills
and $300 of debt payments still due". Before day 10 it warns only when what's spent, the bills and the debt payments still
due already fill the budget, as for bills.

A payment typed by hand under the debt's name is a payment too, so it's counted once and not spread over the days.

## What a person notices

A debt whose payments are never logged counts as due until the cycle ends, as in the Payday plan and Left per day.

## Tests

`lib/debts-in-forecast.test.ts`. Reads only: no stored data, schema or server change. The wording is a draft for the owner's
word.
