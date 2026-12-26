# A statement import never puts an older balance over a newer one

Found by the browser test of 26 Dec 2026 (F11). Owner, 26 Dec 2026: "Continue".

## What was wrong

"Also update this card's Balance Check" is ticked by default, and it always set the balance to the statement's closing
figure and date. With Visa closed at $454.50 on 25 December, a statement up to 20 December put it back to $1,107.86 on
the 20th. The closed cycle's check then read Mismatch.

The figure it was compared with was wrong too: what ESSA expects today, not on the statement's date. So a statement that
matched read as a mismatch by whatever was logged since.

## The change (client only)

- **A newer balance stays.** When the card's balance was set or checked after the statement's closing date, or by closing
  the cycle that ends that day, the import leaves it alone. The tick box is replaced by a sentence that says so.
- **The comparison is as of the statement's date.** Entries after it don't count toward "Expected at check-in".
- **The import says what it did:** "Imported 2 transactions. Visa's Balance Check is now $1,107.86, as of 20/12/2026.", or
  "... wasn't changed."

A closed cycle's own record was never rewritten; the balance it had set was.

## Closing day

When a cycle closed on the statement's own closing day, the statement's rows of that day are already inside the balance
counted at the close. They are marked as inside it, so "Expected now" doesn't take them off a second time. Reopening the
cycle drops the mark with the balance.

## Data

No schema change and no migration. A balance an earlier import moved back isn't put right by itself: its Close history has
the figure counted at the close, and "What you have now" with Update sets it again.

## Tests first

`components/ImportStatement.newer-balance.test.tsx`, and the reopen case in `lib/period-close.phase4.test.ts`.

## Not covered

Rows dated inside a closed cycle still join its totals without a word (F12).
