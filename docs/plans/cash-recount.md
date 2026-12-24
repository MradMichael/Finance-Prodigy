# Cash below zero is worth a recount, not money owed

Owner, 24 Dec 2026: "Continue the improvement i will check at the end". One of the net worth thread's three cash ideas.

## What's wrong

A tracked balance below zero is listed under "What you owe" and counted in Liabilities (`lib/netWorthBreakdown.ts`).
For a card or a bank account that's right. Cash in hand can't be below zero: a cash balance that comes out below zero
means an entry is missing or counted twice, and calling it debt makes net worth look worse for a logging slip.

## The change

A tracked balance paid by cash (`paymentMethod: "cash"`) that comes out below zero leaves both lists and both totals
(net worth counts it as nothing, as it does a currency with no rate) and goes in a new `recount` list. Under the
figures the card says: "Cash LBP is below zero (-L£1,790,000), which cash can't be, so net worth leaves it out. Worth a
recount in Balance Check." A card or bank balance below zero is still owed. A draft for the owner's word.

## Tests (first, failing)

`lib/net-worth-recount.test.tsx`: cash below zero leaves the liabilities and totals and is listed; a card below zero is
still owed; cash above zero is an asset; the card's sentence.

Nothing stored changes, but net worth reads higher by that cash balance from now on, including the month's figure
Home saves; earlier months stay as saved. No data download needed.

**Status:** 🟡 Built on `s121/cash-recount`, not merged.
