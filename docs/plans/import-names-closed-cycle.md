# A statement import says when it changes a closed cycle

Found by the browser test of 26 Dec 2026 (F12).

## What was wrong

Purchases on a statement dated in a cycle you've closed joined that cycle's totals without a word. In the test, four
entries of 3 to 16 December took a closed cycle from $631 to $723.

## The change (client only)

The review step says, before anything is imported, how many of the ticked rows are dated in a closed cycle, which cycle,
and that its totals change. One sentence for each closed cycle, the earliest first. It follows the tick boxes, the
amounts and the dates as they're changed.

The rows start ticked and still import: a statement usually arrives after the cycle has ended, so refusing them, or
asking for the cycle to be reopened first, would get in the way of the ordinary case.

## Rules

- A closed cycle is a close in force, by the dates stored on it, as the sync notices read it. A reopened one isn't.
- A row left unticked, or with no valid amount, isn't counted: it won't be imported.
- The close's own record, and the balances counted at it, aren't touched.

## Tests first

`components/ImportStatement.closed-cycle.test.tsx`.

## Wording (draft for the owner's word)

"2 of these are dated in 26 Nov – 25 Dec 2026, a cycle you've closed. Importing them changes that cycle's totals. Untick
any you don't want.", and the What's new line "Importing a statement now tells you first when it would change a cycle
you've closed."

## Not covered

An entry added, edited or deleted by hand in a closed cycle still changes its totals without a word. Listed for the owner.

No schema change and no data change.
