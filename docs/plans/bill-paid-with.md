# A paid bill comes off the balance it was paid from

Found by the audit of 25 Dec 2026 (2.1). Owner, 26 Dec 2026: "Start the two fixes".

## What was wrong

Confirming a recurring bill logged its payment as cash, always, on every surface: the reminder's "Yes, it's paid",
Confirm on Home, Recurring and My Finances, "+extra", and the cycles from before confirming existed. A $50 gym paid by
card took Cash from $100 to $50 and left the card alone. The only way to put it right was to edit the entry afterwards.

## The change (client only)

- **A bill says how it's paid.** New recurring payment and Edit recurring have "Paid with": Cash, Card (which one) or
  Other, the choices an entry has. Every payment logged for the bill carries it.
- **A bill that doesn't say is asked about once.** At its first payment, "How did you pay Gym?" offers Cash, each saved
  card and Other. The answer logs the payment and is kept on the bill, so the next one is a single tap. "Not now" logs
  nothing. Bills made before this change are asked about the same way.
- **With no card saved** there's nothing to choose, so the payment is cash at once, as before.
- **It's shown.** The bill's row names how it's paid, and the reminder says "Logged Gym, $50.00, paid with Visa •••• 1234."

A payment made another way just once is changed on its entry, as before. "Already logged" links the entry the person
made, which has its own way of paying, so it isn't asked about.

## Data

Three optional fields on a recurring bill (`paymentMethod`, `cardId`, `cardLabel`). No schema change and no migration; the
server stores the copy as it is. Entries already logged are left alone: which ones weren't cash is only known to the
person. If two devices saved the same card twice and the copies collapse, a bill on the dropped one follows the kept one,
as entries do.

An older version of ESSA on another device keeps the fields but still logs cash until it updates.

## Tests first

`app/page.bill-paid-with.test.tsx` (the confirm, with the balances), `components/bill-paid-with.forms.test.tsx` (the
forms, "+extra", the rows) and a case in `lib/cards-merge.test.ts`.

## Not covered

- A credit card's own bill, logged as Needs after the purchases, still counts twice (audit 2.2).
- Entries already logged as cash. The person can open one in Transactions, tap Edit and change its payment method.
