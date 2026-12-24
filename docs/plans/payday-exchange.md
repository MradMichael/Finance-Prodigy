# Payday exchange plan

Owner, 24 Dec 2026: "Continue the improvement i will check at the end". Feature 2 of the ESSA deep dive Doc.

## The change

The Payday plan card gets one line when lira bills are still due before the next payday (generator, Ogero, water):
"Lira bills before payday come to L£13,500,000. With L£2,000,000 on hand, change about $129 at L£89,500." The bills are
the card's own (every bill before payday, `billsBeforePayday`); the lira on hand is the lira cash balances in Balance
Check that are above zero; the rate is your typed lira rate. The dollars are rounded up to a whole dollar so you don't
come up short. No line when the lira on hand covers the bills, or with no lira bills. Nothing is fetched or stored. A
draft for the owner's word.

## Tests (first, failing)

`lib/paydayExchange.test.ts` (the figure and the line) and a case in `components/overview/PaydayPlan.test.tsx`.

Reads only; no data download needed.

**Status:** 🟡 Built on `s124/payday-exchange`, not merged.
