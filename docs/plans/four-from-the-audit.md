# Four from the audit of 25 December

Owner, 27 Dec 2026: "Build all four". Four pull requests, one behaviour each, stacked in this order. Client only: no server
change, and nothing already saved is rewritten. Part 4 adds one field to an account's data (schema 20). The wording is a draft
for the owner's word.

## 1. Paying off a card isn't spending

- A $300 purchase logged on a card, then its $300 bill logged as Needs, showed $600 spent. A debt's Pay sheet also started on
  Needs, a credit card's included.
- **Log an entry** has one more type, "Paying off a card". It asks which card: a debt still owed, a saved card, or another
  one. It lowers the debt, or moves the money to the saved card, and no budget counts it.
- A Needs or Wants entry that reads like a card's bill ("Visa bill") asks if it is one. It only asks: the entry can still be
  saved as it is, for a bill whose purchases were never logged.
- **A debt's Pay sheet** has the same choice. A debt named like a card starts with no type picked, and Save waits for one. Other
  debts start on Needs, as before.
- Stored as what ESSA has always had for money that moves: a Transfer that left its pool, linked to the debt.
- A Transfer that left its pool and is linked to a debt now lowers that debt. It raised it, so changing a logged payment from
  Needs to Transfer by hand made the debt go up by twice the payment. A debt with such an entry changes to the right figure.
- It covers the debt's minimum for the cycle in Payday plan and Can I afford it?, and the monthly report lists it with the
  debt payments. Any other transfer still doesn't (`debt-minimums-due.md`).

Not covered: a card's bill set up as a recurring payment, which still logs as its own type.

Tests: `lib/cardBill.test.ts`, `components/inputpanel/EntrySection.card-bill.test.tsx`,
`components/PayDebtSheet.card-bill.test.tsx`.

## 2. The net worth forecast goes by the usual month

- Statistics added this cycle's result so far, times 3, 6 and 12, to net worth. On day 2, right after a $2,000 salary, the
  year ahead read $24,000 higher. It also took savings off, though what's saved is still yours.
- It now adds what a usual month keeps: income less Needs and Wants, averaged over the last three finished cycles that had
  income, the cycles Can I afford it? already uses. The card says the figure and how many cycles it comes from.
- With no finished cycle yet there's no forecast, and the card says when there will be one.
- Paying down a debt still counts as spending here, so the forecast is a little low for someone with a loan. Projections has
  the payoff dates.

Tests: `lib/affordability.test.ts`, `components/screens/StatisticsScreen.forecast.test.tsx`.

## 3. A one-time bonus doesn't raise the safety net target

- The target is the months you chose times a month's Needs budget. That budget came from this cycle's whole income, entries
  included, so a bonus as big as the salary doubled the target and 100% covered read 50%, until the next cycle.
- It now comes from the monthly income in Setup. A raise saved there still moves it.
- With no income in Setup it goes by what was logged this cycle, as before: there's nothing else to go by.
- The months covered, the health score's safety net part and Can I afford it?'s months of essentials read the same figure, so
  they stop moving with a bonus too. The budget for the cycle still grows with it.

Tests: `lib/safety-net-bonus.test.ts`.

The golden account logs its salary as an entry, so its copy (`lib/golden-9n.json`) was rewritten on purpose in CI's three zones:
its safety net target goes from $14,400 to $7,200, and only the safety net's figures and the score they feed change.

## 4. Deleted goals, debts, bills and trips are kept 30 days

- Deleting one removed it for good, on every device at the next backup. A deleted entry could be put back for 30 days.
- Now Transactions' Recently deleted lists them above the entries, with Restore and Delete permanently. It covers goals, debts,
  recurring payments, trips, assets, tracked balances and money you lent. The question asked before deleting says where they go.
- Deleting still takes the item out of its list and records the deletion as before, so no figure changes and an older copy on
  another device can't bring it back. A copy is kept beside that record, in a new field, `recentlyDeleted`.
- Restore puts it back as it was, on every device: a revival one generation on, as a restored entry has. Deleting it again wins
  over that.
- A bill's payments stay when it's deleted and are detached from it. Restoring the bill links them again, so a cycle already
  paid isn't asked for twice.
- After 30 days the copy is removed. Delete permanently removes it at once, here and on the other devices. Reset all data clears
  them. Download my data leaves them out, as it does deleted entries.
- The copies are part of the account's data, so they're encrypted and backed up with it. The privacy page says they're kept; that
  sentence is a draft for the owner's word.
- Schema 20: the version goes up so that a device on older code, which would drop the new field, stops and asks to update first.
  Nothing is moved.

Not covered: deleted foreign cash entries, categories, category rules and wishlist items are still gone at once. Anything deleted
before this version can't be put back.

Tests: `lib/recentlyDeleted.test.ts`, `components/screens/TransactionsScreen.deleted-items.test.tsx`, `lib/exportData.test.ts`,
and the two-device server test (`server/test/sync-every-kind.test.ts`), which deletes the way the screens now do.
