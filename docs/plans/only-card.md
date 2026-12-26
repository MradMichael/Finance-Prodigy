# Choosing Card picks the only card

Found by the browser audit of 26 Dec 2026 (its problem 7). Owner, 26 Dec 2026: "Fix all five".

## What was wrong

With one card saved, tapping Card under "Payment method" left that card unpicked, and nothing said so. The entry was saved as
"paid by card" with no card on it. The card's balance counts entries on that card only, so neither its balance nor net worth
moved.

## The change (client only)

With exactly one card saved, tapping Card picks it, on every form that asks: Log an entry, Edit entry, Pay a debt, a goal
contribution, a recurring bill, a transfer and foreign cash. "+ New card" still unpicks it, and Cancel there picks it again.
With several cards nothing is picked for the person, as before.

## Entries already saved

Not changed. An entry saved as Card with no card stays as it is until someone opens it, taps Card and saves. ESSA can't know
from the entry which card it was, or whether that card was the only one then.

## Tests first

`components/only-card.test.tsx`.

## Not covered

With several cards and none picked, an entry can still be saved with no card on it.

No server change, no schema change, no data change.
