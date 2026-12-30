# The budget warning counts a bill once, not every day

Audit of 25 Dec 2026, 2.7. Owner, 30 Dec 2026: "Fix the figures".

## What's wrong

From day 10 of a cycle, Home's Budget card spreads what was spent so far over the whole cycle: spent, divided by the days
gone, times the days in the cycle. A bill is paid once, but it's spread too. With a $1,000 Needs budget, $600 of rent paid on
the 3rd and $100 of groceries read on day 10 as "you'll exceed it by ~$1170". Before day 10 the same sum brings the lighter
warning, and the alert "Needs is on pace to go over budget", from the day the rent is paid.

It misses the opposite too: a bill still due this cycle isn't in the forecast at all.

## The change

The forecast is day-to-day spending spread over the cycle, plus the bills already paid, plus the bills still due before the
next payday. So paying a bill early or on its day gives the same forecast. In the example: $310 + $600 = $910, no warning.

**A bill, not day-to-day spending** (`lib/billPayments.ts`), is an entry in Needs or Wants that is one of these:

- a payment of a recurring bill, or an extra one;
- a debt payment;
- typed by hand under a recurring bill's name;
- typed by hand about once a month (the bills Recurring offers to add);
- in a category paid by the month or the year: Rent / Mortgage, Utilities, Insurance, Subscriptions, Education;
- in a category you marked as a planned payment in Day by day.

**Still due** is the Payday plan's own list (`lib/billsBeforePayday.ts`), this cycle's dates only: one already paid early or
logged by hand is left out, and lira is at today's rate. Each counts in its own bucket. A date left unpaid from an earlier
cycle isn't in the forecast: it has its own overdue alert, and months paid but never confirmed would bring a false warning.

**Before day 10** the warning shows when day-to-day spending alone is heading past the budget, or when what's spent and the
bills still due already fill it. Neither depends on whether a bill was paid early.

The dollar figure shows only when it's $1 or more.

## Not covered

- The Savings line keeps its own forecast.
- A debt's minimum still due isn't added: until it's paid, nothing says whether it's a Need or a Want.
- A one-off big purchase in another category is still spread over the days until its category is marked as planned.

## Tests

`lib/bills-not-daily.test.ts`. Reads only: no stored data, schema or server change. The wording is a draft for the owner's
word.
