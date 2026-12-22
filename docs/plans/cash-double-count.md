# Two cash balances: each entry moves only one

Owner (20 Dec 2026), on the Net worth card: "These are misleading". His pick (20 Dec): "Do both", row lines (PR 142)
and this plan.

## What's wrong

A tracked balance picks up an entry by its payment method (and card), never by currency (`movesTrackedBalance`,
`client/lib/localData.ts`). The owner tracks two cash balances, Cash (USD) and Cash LBP, both on "cash". So every
cash entry comes off both: a $10 cash lunch takes $10 off Cash and L£895,000 off Cash LBP. That is why both read about
$2,210 below zero on 20 Dec, and why net worth lists both as money owed.

## What changes (one behaviour)

When two or more tracked balances share a payment method (and card), an entry moves only one of them:

1. the balance in the entry's own currency;
2. if none is in that currency (a euro entry in Marseille, say), the dollar balance; if none is in dollars, the
   first one added. The owner left this open and said "Build everything till the end" (21 Dec), so it is built with the
   dollar balance; switching to "first one added" is a one-line change.
3. Two balances in the same currency on one method (two dollar wallets on cash): the first one added takes the entry.
   Before, both took it.

A payment method tracked by one balance works as today: every entry on it moves it, at its own day's rate.

Every reader goes through the one rule, so Home's net worth, Balance Check, closing a cycle, the currency screen's
holdings and the "entries left out" lines all agree: `movesTrackedBalance` takes the other balances on the same
method, and its five callers (`computeDashboard.ts` lines ~398, ~427, ~1017, ~1083; `missingEntries.ts` ~84, ~116)
pass them.

## What it does to his figures

- Nothing stored changes: no schema bump, no data rewrite. Only the figures worked out from the entries change.
- Cash and Cash LBP each stop counting the other's entries, so both go up (by roughly what the other spent since its
  start). Whether either is still below zero depends on cash income and withdrawals logged to it.
- Past cycle closes keep the figures they stored. Balance Check's "change since your last check" may jump once, since
  the check's stored figure was worked out the old way. After merge he counts both and confirms them in Balance Check,
  which re-anchors each.

## Tests first (RED before GREEN)

- Cash (USD) + Cash LBP on cash: a USD entry moves only Cash; a lira entry moves only Cash LBP.
- A euro entry moves the dollar balance (or what the decision says).
- One balance on cash: USD and lira entries both move it, as today.
- Two cards: each still moves only its own card's balance.
- Net worth and Balance Check read the same figure for each balance.

## Not in this PR (for the owner's list)

- How a cash balance below zero shows. Real cash can't be below zero, so "owed" misleads; it usually means cash in
  (a withdrawal or cash income) wasn't logged. Idea: list it as "below zero, worth a recount" and keep it out of
  liabilities. Own plan and PR once he says.

## The golden test

`golden-9n.test.ts` pins every figure of a sample account that has two wallets on cash, one in lira and one in dollars,
so it pinned the double count. Its file `golden-9n.json` is rewritten on purpose in this PR, in CI's three zones, and
only the figures that come from the two wallets change.

## What's new (draft)

"Cash in dollars and cash in lira no longer both drop when you log a cash entry." (2027-01-11)

## Before merge

His Download my data and his yes to a Neon branch copy, as for earlier formula changes; then his live check:
1. Open Balance Check and note Cash and Cash LBP.
2. Log a $1 cash test entry: only Cash moves. Delete it.
3. Count both and confirm them.
