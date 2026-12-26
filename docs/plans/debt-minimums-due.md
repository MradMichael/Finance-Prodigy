# Minimum debt payments come off what's free to spend

Found by the browser test of 26 Dec 2026 (F10). Owner, 26 Dec 2026: "Continue".

## What was wrong

The Payday plan's "Left to spend" and Can I afford it? took off the bills still due, but not the minimum payments on
debts. With $200 a month of minimums, both showed $200 too much, while the Debt card on the same screen planned for it.

The Debt card's total is more than the minimums: it adds 30% of the savings target. That part is already inside "Still to
save", so only the minimums were missing.

## The change (client only)

`lib/debtPaymentsDue.ts` gives what's still to pay this cycle on each debt: its minimum, less what was paid on it this
cycle, and never more than what's owed.

- **Payday plan:** a row "Debt payments still due", with the names, taken off "Left to spend" and the figure a day.
- **Can I afford it?** and the wishlist's button: taken off "Free this cycle" for one payment.
- With no debt, or nothing left to pay this cycle, both read as before.

## Counted once

- A payment recorded on the debt is in the cycle's spending, so it comes off the minimum still due. Paying more than the
  minimum leaves nothing due. A payment logged as a transfer isn't spending, so it leaves the minimum as it is.
- A payment typed by hand under the debt's own name, not linked to it, counts too.
- A debt that's also set up as a recurring bill with the same name is left to that bill.

## Rules

- A debt has no due date in ESSA, so the minimum is due once in each pay cycle. A minimum missed in an earlier cycle isn't
  added.
- A debt with its balance or minimum missing gives nothing.
- A debt in another currency counts at today's rate.

## Tests first

`lib/debtPaymentsDue.test.ts`, and cases in the tests of the Payday plan and Can I afford it?.

## Not covered

- "Every month" in Can I afford it? uses your last three finished cycles, where the payments you logged already count.
- A payment recorded as Savings also lowers "Still to save". The plan adds money already saved back to "Left to spend",
  for any saving: that is its own fault, listed for the owner.

No schema change and no data change: it only reads.
