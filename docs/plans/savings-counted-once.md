# The savings line counts each saving once

Left open by [bills-not-daily](bills-not-daily.md). Owner, 31 Dec 2026: "Fix the three figures".

## What's wrong

From day 10 of a cycle, the savings line on Home's Budget card spreads what was saved so far over the whole cycle. Saving is
mostly done once or twice, often on payday. With a $400 target, $200 saved on the 3rd reads on day 10 as "On pace for 155% of
this month's savings target", and the figure falls a little every day after that. Half the target is still to save.

A saving set up in Recurring and still due isn't counted at all.

## The change

The line says what's saved, and adds only savings that are set up:

- nothing still due: "50% of this month's savings target met so far.", the words it already used before day 10;
- savings still due in Recurring this cycle: "50% of this month's savings target met so far, and 75% with the $100 of savings
  still due.";
- target met: "Savings target already met this month.", as before.

Still due is the Payday plan's own list (`lib/billsBeforePayday.ts`), this cycle's dates only, as for bills.

There's no guess from a few days any more. Someone who saves a little every week sees what's saved so far; setting it up in
Recurring brings the weeks to come in.

## Tests

`lib/savings-counted-once.test.ts`. Reads only: no stored data, schema or server change. The wording is a draft for the
owner's word.
