# Every unpaid date of a bill counts

Audit of 25 December, 2.3. Owner, 28 Dec 2026: "Fix the figures".

## What's wrong

The Payday plan and Can I afford it? count an overdue bill at its first unpaid day and again from today on. The days in
between are left out: a $600 rent unpaid since September counts $1,200 in December, not $2,400. "Left to spend, a day" and
"Free this cycle" are too high by the missing months. The rest of the app already says "3 overdue".

## The change

- `billsBeforePayday` gives a row for every unpaid day of a bill, then its dates before payday. The unpaid days are the ones
  the reminder and Recurring already count (`overdueCycles`, shared with `nextConfirmTarget`).
- Each day follows the rules the first one did: a day confirmed, or paid and logged by hand, is left out; a total cap stops
  the count, the last payment only what's left; days before the bill's payments were confirmed at all aren't owed.
- A capped bill's day logged by hand now takes its amount off the cap at every day. It did at the first day only.
- The Payday plan names it: "Rent (4 times, 3 overdue)".
- With two or more overdue payments both screens add: "3 of these payments are overdue. Paid one already? Confirm it in
  Recurring and it comes off." Confirming logs the payment on its own due day, so it lands in that month's spending.

A recurring Savings payment missed in past months counts for each month as well, like any other bill.

This replaces "Overdue bills count once" in `bills-before-payday.md`.

## Not changed

Renewing soon, the reminder and the phone reminders: one row per bill, with how many are overdue.

## Storage

None. Reads only.

## Tests

`lib/billsBeforePayday.test.ts`, `lib/billsBeforePayday.logged.test.ts`, `lib/paydayPlan.test.ts`,
`components/overview/PaydayPlan.test.tsx`, `components/screens/AffordScreen.test.tsx`.

The wording is a draft for the owner's word.
