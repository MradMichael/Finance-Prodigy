# The Payday plan doesn't add saved money back to "Left to spend"

Found on 26 Dec 2026 while adding debt minimums to the plan (docs/plans/debt-minimums-due.md).

## What was wrong

Money saved this cycle lowered "Still to save", and was taken off nowhere else. So each dollar saved came back as a
dollar left to spend. Salary $2,000, target $400: with nothing saved the plan set $400 aside; once the $400 was saved,
"Left to spend" went up by $400, money already put away.

## The change (client only)

- "Left to spend" also takes off what's saved this cycle so far.
- A row "Saved so far", under "Spent so far", shown once there is some, so the rows add up.

Saving toward the target now leaves "Left to spend" as it was. Saving past the target lowers it by the extra.

## Not changed

- **Can I afford it?** and Home's "Left after spending and saving" already take saving off.
- Money moved as a transfer isn't saving in ESSA's totals, so it's in neither row.

## Tests first

Cases in `lib/paydayPlan.test.ts` and `components/overview/PaydayPlan.test.tsx`.

## Wording (draft for the owner's word)

"Saved so far", and the What's new line "The Payday plan no longer counts money you've already saved as left to spend."

## Not covered

A recurring bill in the Savings bucket is under "Bills still due" and inside "Still to save" until it's paid, so the plan
sets it aside twice. Listed for the owner.

No schema change and no data change: it only reads.
