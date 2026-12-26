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

## 3. A new amount on an old recurring bill says when it changes a closed cycle

- A recurring bill from before ESSA asked to confirm each payment is counted in its older cycles from its own amount. So a new
  amount on it moved those cycles' totals too, closed ones included, and nothing said so.
- The notice for a change by hand (`hand-changes-closed-cycle.md`) now covers it: "That changed the totals of Aug 2026, a cycle
  you've closed." The change is saved as usual, and the notice stays until it's dismissed.
- It speaks when the bill's part in the cycle changes: its amount, currency, type, how often, its dates, or the bill deleted.
  Not for its name, icon, category or how it's paid, nor for a bill whose payments are all confirmed one by one.

Tests: `lib/closedCycleNotice.bills.test.ts`, `app/page.closed-cycle-change.test.tsx`.
