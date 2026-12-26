# The browser audit's small problems

Found by the browser audit of 26 Dec 2026, in its list of smaller problems. Owner, 26 Dec 2026: "Yes, do both" (the five fixes
live, and these small ones built). Six pull requests, one group each. No server change, no schema change, and nothing already
saved is rewritten. The wording is a draft for the owner's word.

## 1. Balances in their own currency, in full

- Close a cycle: a lira or euro account asked for lira or euros under an expected amount in dollars only. It now says
  "expected about L£10,000,000 ($111.73)". The gap is still worked out in dollars, as before.
- The reconciliation showed a euro balance in dollars and a lira one in lira. Each now reads in its own currency.
- "Last checked: $454.5", an asset's value and a statement's "$1107.86" are written like every other amount.
- A balance correction's row read "$0.00", since it moves no money. It shows how far it moved the balance: "+$1,200.00".

Tests: `components/balances-in-full.test.tsx`.
