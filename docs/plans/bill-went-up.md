# Bill went up

Owner's ask (23 Dec 2026, "Continue with the improvements"), second of the five ideas sent on 21 Dec.

## What a person sees

On the Recurring screen, a bill whose last payment cost more than the one before gets one line under it:

> Went up: $52.00 last time, $45.00 the time before.

Amounts are in the bill's own currency, as its row shows them. The line goes away once a later payment is no higher.

## Rules

- A payment of a bill is a confirmed entry for it: linked to the item (`recurringId`), not detached (`cycleDate: null`), not deleted, with an amount, in the bill's currency.
- Payments are grouped by the cycle they paid (`cycleDate`, or the entry's date when it has none), so two entries for one cycle count as one payment.
- The line shows only when the newest cycle's payment is higher than the cycle before it by at least a cent.
- A payment in another currency than the bill's is skipped, so no rate change reads as a price change.

## Not in this PR

- Nothing on Home or in the due reminder. That can come later on his word.
- No stored-data change and no new setting.

## Tests first

- `client/lib/billWentUp.test.ts`: the rule above, case by case.
- `client/components/screens/RecurringScreen.went-up.test.tsx`: the line on the row, and no line when it went down or stayed the same.

What's new (2027-01-20): "The Recurring screen now says when a bill cost more than the time before."
