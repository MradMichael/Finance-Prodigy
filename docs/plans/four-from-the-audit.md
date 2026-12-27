# Four from the audit of 25 December

Owner, 27 Dec 2026: "Build all four". Four pull requests, one behaviour each, stacked in this order. Client only: no server
change, no schema change, and nothing already saved is rewritten. The wording is a draft for the owner's word.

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
