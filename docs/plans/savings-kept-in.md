# Savings held in a tracked balance count once

Audit of 25 December, 2.6. Owner, 28 Dec 2026: "Fix the figures".

## What's wrong

Net worth adds the safety net, every goal and every tracked balance. When the savings sit in a balance that's tracked, that
money counts twice: a card holding $5,000, $3,000 of it the safety net, makes a net worth of $8,000. ESSA has nowhere to say
where savings sit, and doesn't mention it.

## The change

- **Setup's safety net and Edit goal** have a new field, "Kept in": one of the tracked balances, or "Not in a tracked
  balance". It shows once there's a tracked balance.
- **Net worth** counts money kept in a tracked balance there, once. The balance's row says what it includes: "Includes Safety
  net ($3,000.00)". The Currency screen's holdings do the same for goals.
- **Saving into it raises that balance** by what was paid in cash or by card, after its last check. Saving from the balance it
  sits in leaves the balance as it was, since the money never left. Before, the expected figure dropped by the saving and
  Balance Check asked about the difference.
- "Other" says nothing of where the money came from, so it raises nothing. A correction of what's saved moves no money. Money
  spent from the safety net leaves the balance that paid; kept outside the tracked balances, see
  [safety-net-spent-once](safety-net-spent-once.md).
- **Until it's said, nothing changes**, and the Net worth card names each one: "Safety net and Seoul trip: if this money sits
  in a balance you track, it's counted twice. Say where it's kept." Setup and Goals are one tap away. It shows only while a
  tracked balance holds something.
- A balance that holds less than what's kept in it is taken at its word, and the card says so.
- When the balance is deleted, has no figure, has no rate, or is cash below zero (which net worth leaves out), the savings
  count on their own again. After a deletion the card asks again.

Once said, net worth goes down by what was counted twice. Earlier months stay as they were saved, so the chart shows a step.

## Storage

Two optional fields: `safetyNetKeptIn` on the account, synced with the safety net's target, and `keptIn` on a goal. An id, or
null for "Not in a tracked balance"; absent is "Not said yet". No schema change and nothing to migrate, as for `salaryIntoBalanceId`:
an older version keeps both fields and goes on counting twice until it updates. When two devices' copies of one card's balance
collapse into one, both fields follow it.

## Not covered

- New goal has no field; the card asks after it's added.
- A goal split over two balances: pick the one that holds most of it, or make two goals.

## Tests

`lib/kept-in.test.ts`, `components/kept-in.ui.test.tsx`.

The wording is a draft for the owner's word.
