# "Left per day" takes off what's still to pay

Audit of 25 Dec 2026, 2.7. Owner, 30 Dec 2026: "Fix the figures".

## What's wrong

Day by day's "Left per day" is the budget for Needs and Wants, less what was spent, over the days left. The bills still due
before payday aren't taken off, and neither are debt payments, made or still due. With a $1,600 budget, $100 spent by day 10
and $600 of rent due on the 28th, it says $68 a day, when $41 is free. The Payday plan on Home gives the smaller figure for
the same account.

## The change

Left per day = (the budget for Needs and Wants, less what was spent, less debt payments made, less bills still due, less debt
minimums still due) / days left, today included.

- **Bills still due:** the Payday plan's own list (`lib/billsBeforePayday.ts`): overdue ones included, one paid early or logged
  by hand left out, lira at today's rate. A Savings bill isn't taken off, since savings aren't in this budget.
- **Debt payments:** the ones logged in Needs or Wants this cycle, and the minimums still due (`lib/debtPaymentsDue.ts`).
  Taking off only the ones still due would raise the figure the moment one is paid.
- A debt that's also a recurring bill counts once, now also when that bill's first date is later in the cycle. The Payday plan
  and Can I afford it? counted it twice in that case, and share the fix.
- Under the figure, a line says what was taken off: "After $600 of bills still due and $400 of debt payments."
- Two or more overdue payments bring the same line as on the Payday plan: confirm the ones already paid.
- When it goes below zero because of what's still to pay, it says so in place of "Over budget".

So paying a bill or a debt doesn't move the figure. The days, their shades, "Spent so far" and past periods stay as they are.

With the same income and savings no higher than their target, it now matches the Payday plan's "a day to spend".

## Not covered

- A one-off income (a gift, a bonus) is in the Payday plan and not in this budget, which goes by the salary alone.
- Saving more than the target lowers the Payday plan's figure and not this one.

## Tests

`lib/left-per-day.test.ts`, `components/screens/DailySpendScreen.test.tsx`. Reads only: no stored data, schema or server
change. The wording is a draft for the owner's word.
