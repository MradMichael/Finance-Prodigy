# Money spent from the safety net leaves net worth once

Found while building [savings-kept-in](savings-kept-in.md). Owner, 28 Dec 2026: "fix the third".

## What's wrong

An entry marked "Pay this from Safety net" lowers the safety net and the tracked cash or card it's paid with. When the safety
net is kept somewhere else, net worth holds both, so a $200 repair takes $400 off it. Paying a $200 debt that way takes $200
off, though net worth shouldn't move.

## The change

- **Kept outside the tracked balances** (Setup, "Safety net kept in": "Not in a tracked balance"), what the safety net covers
  comes to the balance that paid and leaves with the payment. So the payment lowers the safety net alone, and the balance's
  expected figure and Balance Check stay as they were. Covering $300 of $325, the balance goes down by $25.
- The same when it's kept in a tracked balance with no figure or no rate, since net worth then counts the safety net on its own.
- **Kept in a tracked balance** that counts, nothing changes: the safety net has no figure of its own in net worth, and the
  balance that paid goes down, once.
- **Until it's said, nothing changes.** The safety net may sit in the very card that paid, and the card's figure is then right.
  The Net worth card already asks where it's kept.
- Setup says it while "Not in a tracked balance" is picked: "Money spent from it doesn't lower the cash or card you pay with:
  it comes off your safety net alone."

It counts entries since the balance's last check, so a balance checked after the payment keeps the figure given then. Reads
only: nothing stored changes, no schema change.

## Not covered

- Kept in cash that came out below zero, which net worth leaves out: a payment by card still counts twice until the cash is
  counted again.
- Paid by card with the safety net's money never moved to it: Balance Check then shows the difference, and the safety net is
  the figure to correct.

## Tests

`lib/kept-in.test.ts` ("spending from a safety net kept apart"), `components/kept-in.ui.test.tsx`.

The wording is a draft for the owner's word.
