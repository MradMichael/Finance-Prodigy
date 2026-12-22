# Yearly costs set aside (a new section)

Owner's ask (21 Dec 2026): "Can you work on all and suggest a new section in the app that might be beneficial", then,
on three ideas, "Build everything till the end". The second of the three, after Can I afford it? (PR 148).

## Why

A bill that comes every few months or once a year (car registration, insurance, school fees) lands whole on the
cycle it's paid in. Recurring already knows these bills; nothing spreads them out.

## What it is

A new screen, **Yearly costs**, after Recurring in the menu. It lists every active recurring bill that comes every 2
months, every quarter, every 6 months or every year (Needs and Wants; a Savings item is already saving), soonest due
first. For each:

- its amount (in its own currency, with dollars beside a lira amount), how often, the next due date and how many months
  away it is;
- **Spread out**: its amount over the months it covers (a yearly $600 bill is $50 a month);
- **To be ready on time**: what's still to put aside, over the months left before it's due (at least one);
- **Save for it as a goal**: one tap makes a goal with the bill's name, amount, currency and next due date, the same way
  Wishlist's "Save toward this" does. When that goal exists, the row shows its progress instead of the button, and
  "To be ready on time" counts what the goal already holds.

At the top: **Put aside each month**, the sum of the Spread out figures in dollars, so none of them lands on one cycle.
A bill whose amount is missing is left out of the total and named under it, as elsewhere in ESSA.

## Rules

- The next due date is Recurring's own (nextOccurrence). Months left = whole months to it, rounded up, at least 1.
- A goal counts as the bill's when its name is the bill's name and its target date is the bill's next due date, and it
  isn't reached or paused. After the bill is paid, the next due date moves on and the button offers a goal for the
  next one.
- Lira converted at the current rate; another currency at its own rate, left out (and named) with none.

## Storage

No schema change. The only write is the goal the person asks for, an ordinary goal (synced and merged like any other).

## Tests (first, failing)

- lib/yearlyCosts.test.ts: which bills are listed (frequency, bucket, ended, missing amount), spread out per frequency,
  months left and "to be ready" with and without a goal, goal matching (name and date; reached or paused don't
  count), the monthly total, the order.
- components/screens/YearlyCostsScreen.test.tsx: in the menu after Recurring; rows and total; the goal button writes
  one goal with the bill's figures and then shows progress; the empty state.
- Wiring like the other screens.

## Wording (drafts for the owner's word)

Title "Yearly costs", subtitle "Bills that come every few months or once a year, spread over the months between them.",
"Put aside each month", "Spread out", "To be ready on time", "Save for it as a goal", and the What's new line "New:
Yearly costs spreads bills that come every few months into a monthly amount to put aside."

## Size

One PR, after PR 148 merges: lib/yearlyCosts.ts, components/screens/YearlyCostsScreen.tsx, the menu and page wiring,
What's new, two test files, roadmap Phase 10 status.
