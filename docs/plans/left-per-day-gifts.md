# "Left per day" counts one-time income

Owner, 30 Dec 2026: "Fix the gift gap", found while building [left-per-day-bills](left-per-day-bills.md).

## What's wrong

A gift, a bonus or any other Income entry raises the cycle's income on Home, Budget, Statistics, the Payday plan and Can I
afford it?. Day by day goes by the salary alone, so its budget is lower than theirs. With $2,000 of salary, a $300 gift, $100
spent and $600 of rent due, 22 days before payday: the Payday plan has $51.82 a day to spend, Left per day says $40.91.

## The change

Day by day's budget is the salary plus the cycle's Income entries, times the Needs and Wants percentages: what every other
screen does (`computeDashboard`'s `income`, `budgetTargets` and `periodTotals`).

- **Split, not all free to spend.** At 50/30/20, $300 adds $240 here and $60 to the savings target, as in the Payday plan.
- **Each entry at its own day's rate.** One in a currency with no rate that day isn't counted, and is named in the line that
  already names spending left out.
- **Dated ahead in this cycle, it counts**, as on the other screens and as spending dated ahead does here.
- **Only Income entries.** A transfer, a loan received, a refund, a saving, a deleted entry or one with no amount adds nothing.
- **A salary logged as Income as well** as set in Setup counts twice, as it does on the other screens. The entry form already
  warns about it.
- **With no salary but some income**, there's a budget, as on Home.
- **Past periods** get the same budget the rollover and the usual month already give them, so "Budget" there can rise.
- A day's darker shade goes by the daily budget, so it follows.

The safety net target and the net worth forecast leave one-time income out on purpose, and don't read this budget.

## Not covered

- Saving more than the target lowers the Payday plan's figure and not this one.
- The entry form names its savings target as a percentage of the salary, though the amount beside it counts a gift.

## Tests

`lib/left-per-day-gifts.test.ts`. Reads only: no stored data, schema or server change.
