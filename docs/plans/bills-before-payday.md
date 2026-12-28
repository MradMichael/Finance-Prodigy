# Bills before payday (Payday plan and Can I afford it)

Owner's pick (23 Dec 2026): "All three", from the ESSA deep dive's top three picks; this is fix 1, "Count every bill
before payday".

## What's wrong

Both screens took their "bills still due" from Overview's Renewing soon rows (`upcomingRenewals`). Those rows stop 7
days ahead (`RENEWAL_WINDOW_DAYS` in computeDashboard.ts) and give each bill once, at its next date. So on payday:

- a bill due 8 to 30 days later wasn't counted at all;
- a weekly bill counted once, not four or five times;
- an overdue bill hid that bill's date in this cycle.

"Left to spend, a day" on the Payday plan and "Free this cycle" on Can I afford it came out too high by those bills.
Their unit tests pass bills in by hand, so they didn't see it.

## The fix

A new reader, `lib/billsBeforePayday.ts`, gives every recurring payment still to pay from today up to the day before
the next payday:

- The first row of each bill is the one Renewing soon shows: its first overdue day, or its next date not yet
  confirmed. Overdue bills count once, as before (since 28 Dec 2026, at every unpaid day: `every-unpaid-date.md`).
- Then every later date of that bill before payday that isn't confirmed.
- A bill with a total cap stops at the cap; the last payment is only what's left.
- A bill that has ended, or has no amount, gives nothing. A bill due on payday itself belongs to the next cycle.
- Each row keeps its own currency; the screens convert to dollars at the current rate, as before.

The Payday plan and Can I afford it read it in place of Renewing soon. Renewing soon itself doesn't change: it stays the
next 7 days.

## Decision for the owner's word

An overdue bill now counts at its overdue day and again at its date in this cycle (rent unconfirmed for November and due
again on 5 December counts twice). That matches the rest of the app, where a bill not confirmed isn't paid. If you mostly
don't confirm bills, this reads as too much; the other way is to drop the overdue row when the bill has a date in this
cycle. My pick: keep it as built.

## What this doesn't fix

- A bill you logged by hand, without Confirm, can still count in "Spent so far" and again in "Bills still due" (fix 3
  of the deep dive, not picked).

## Storage

None: no schema change, no backup or sync change. Reads only.

## Tests (first, failing)

- lib/billsBeforePayday.test.ts: a bill 19 days ahead, every date of a weekly bill, payday itself left out, confirmed
  dates left out, an overdue bill, a capped bill's last payment, an ended bill and a missing amount, lira kept as lira.
- components/overview/PaydayPlan.test.tsx: a bill 19 days after payday is named and counted.
- components/screens/AffordScreen.test.tsx: a bill 18 days ahead comes off "Free this cycle".

## Wording (draft for the owner's word)

What's new: "The Payday plan and Can I afford it? now count every bill before payday, not only the next 7 days."

## Size

One PR: one new reader and its tests, one line in each screen, two component tests, What's new, this plan.
