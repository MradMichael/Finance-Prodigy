# A change by hand in a closed cycle says so

Found on 26 Dec 2026 while doing the same for statement imports (docs/plans/import-names-closed-cycle.md). Owner, 26 Dec
2026: "Merge, fix next two".

## What was wrong

Adding, editing, deleting or restoring an entry dated in a cycle you've closed changed that cycle's totals without a word.

## The change (client only)

The change is saved as usual, and a notice then names the closed cycle: "That changed the totals of 26 Nov – 25 Dec 2026,
a cycle you've closed." It blocks nothing and stays until it's dismissed. It's in one place, where every screen's change
is saved, so it covers bills confirmed late, debt and goal payments and foreign cash too.

## When it speaks

- When an entry's part in the cycle's totals changes: income, Needs, Wants and Savings.
- An entry moved from one closed cycle to another names both.
- Not for a description, a category or a note, nor for a transfer, which is in no total.
- Not for a statement import, whose review says it first, nor for closing or reopening a cycle.
- Not when the change couldn't be stored: that has its own message, and nothing changed.

A closed cycle is a close in force, by the dates stored on it, as the import and the sync notices read it.

## Tests first

`lib/closedCycleNotice.test.ts`, and `app/page.closed-cycle-change.test.tsx` on the real Home.

## Wording (draft for the owner's word)

The sentence above, and the What's new line "Changing an entry in a cycle you've closed now tells you its totals changed."

## Not covered

- A recurring bill from before ESSA asked to confirm each payment is counted from its own amount, so editing that amount can
  also move a closed cycle's totals.
- A category edited in a closed cycle moves its spending by category, not its totals.

No schema change and no data change.
