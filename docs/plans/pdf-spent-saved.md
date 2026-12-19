# The PDF report's Spent and Saved match Home

Found in the live test, 18 Dec 2026 (F1), planned by the laptop's fix plans the same day. Owner's word, same day: "Go
with your picks" (the ledger total is split into spent and saved).

## What was wrong

The report's "This month" card printed `totalSpend` as Spent, and `totalSpend` counts savings too; Saved was income
minus that, beside a rate that is savings over income, so the two figures on one card measured different things.
Home changed in session 33 and PR 118, and the report didn't. Live on 18 Dec: Home showed Spent $179, Saved $200, Left
$2,771; the report showed Spent $379, Saved $2,771 · 6.3%. The ledger's header total counted savings rows as spending
too.

## The change

- `monthSummary(month)` in `computeDashboard.ts`: spent (needs + wants), saved, the saving rate, how far spending went
  past income, its share of income, and what's left after spending and saving. Home's month cards and its "Left" line
  and the report both call it, so the two can't drift apart again.
- The report's "This month": Spent = needs + wants, with Home's line under it ("$X more than your income", or "N% of
  income, before saving"); Saved = what was saved · rate; and Home's line for what's left (or for how far spending and
  saving went past income).
- The ledger header gives the two parts: "$X spent · $Y saved" (`spentByBucket`).
- Tests first: `lib/printReport.spent-saved.test.ts` (red on main), and `monthSummary` unit tests.
- Tests that read the old ledger total (`volume`, `wants-totals-agree`) now read spent and saved; the 9-N golden copy
  is rewritten for its report text only (every other figure in it is unchanged, checked in all three zones).
- One What's new line, a draft for the owner's word.

No schema change, no data change.

## Not in this change

- The ledger rows still show whole dollars, as the summary cards do.
