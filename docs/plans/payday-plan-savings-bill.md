# The Payday plan sets a Savings bill aside once

Found on 26 Dec 2026 while fixing saved money (docs/plans/payday-plan-saved.md). Owner, 26 Dec 2026: "Merge, fix next
two".

## What was wrong

A recurring bill in the Savings bucket is money you'll save, so it's part of the savings target. Until it was paid, the
plan took it off under "Bills still due" and again inside "Still to save". With a $400 target and a $150 Savings bill
due, "Left to spend" read $150 too low, and jumped up by $150 when the bill was paid.

## The change (client only)

"Still to save" is now the target, less what's saved so far, less the Savings bills still due, never below 0. The bill
stays named under "Bills still due".

Paying the bill moves it from "Bills still due" to "Saved so far" and leaves "Left to spend" as it was. A Savings bill
past the target takes the extra off "Left to spend".

## Not changed

Can I afford it? takes the bills still due off what's left this cycle and doesn't set the savings target aside, so it
counted a Savings bill once already.

## Tests first

Cases in `lib/paydayPlan.test.ts` and `components/overview/PaydayPlan.test.tsx`.

## Wording (draft for the owner's word)

The What's new line "The Payday plan now sets a recurring savings bill aside once, not twice."

No schema change and no data change: it only reads.
