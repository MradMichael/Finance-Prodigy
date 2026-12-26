# Five more small ones, after the browser audit

Left over from `audit-small-problems.md`: two that were the owner's to choose, and three found on the way. Owner, 26 Dec 2026:
"Yes, do both" (the small fixes live, and these five built, each with the pick suggested to him). Five pull requests, one each.
Client only: no server change, no schema change, and nothing already saved is rewritten. The wording is a draft for the owner's
word.

## 1. Setup says when a payday change makes one very long cycle

- Payday moved from the 1st to the 26th can leave one cycle of 55 or 56 days, and that cycle is judged on one month's income.
  Setup named its dates and said nothing of its length.
- Every range Setup names before a payday change is saved now adds "(55 days, judged on one month's income)" when the cycle is
  longer than 45 days, the length the app already treats as too long for a payday change.
- The figures stay as they are: nothing about how a long cycle is counted changes.

Test: `components/screens/SetupScreen.long-cycle.test.tsx`.

## 2. Any of your currencies in Money you lent and Can I afford it?

- Both offered dollars and lira only, where every other form offers each currency the person has added.
- Both now offer the same list. A loan stays in its own currency; the total counts it at today's rate, as it does lira.
- The limits on an amount follow the currency's own rate, and the small print names "other currencies" once there are some.

Test: `components/screens/lent-afford-currencies.test.tsx`.
