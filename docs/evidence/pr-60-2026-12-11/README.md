# PR #60: the payday log, migrated with nothing re-sliced (TODO 171, A, PR 1, 2026-12-11)

A deploy check, at 390 and 1280. One in-memory server ran throughout, and one Edge profile was kept on disk across both phases. One throwaway account per width (an `example.invalid` address; the exports hold no address, and the only name is "Quartz Nine").

**The seed** (`seed-171`, schema 12): fourteen months at a 27th payday. Entries on the 1st, the 25th (a salary top-up), the 26th, the 27th (to savings) and the 28th of each month: the days around the payday. Plus the income history for every period and a budget-rule history.

## The two phases

1. **The old build** (main, `ee12a1a`, schema 12):
   - sign up, turn backup on, import the seed;
   - export (`export-before-*`);
   - read Home, Budget, Statistics and Journey as text (`figures-before-*`).
2. **The new build** (this PR, `d3d050c`, schema 13), on the same port, the same server and the same profile:
   - sign in; the stored copy migrates as it loads;
   - export (`export-after-*`);
   - read the same four screens (`figures-after-*`).

## The result (`live-171-before-*`, `live-171-after-*`)

At both widths:

| | Before | After |
|---|---|---|
| `schemaVersion` | 12 | 13 |
| `paydayLog` | none | `[{ "fromKey": "1970-01", "day": 27 }]` |
| `cycleStartDay` | 27 | 27 |
| entries | 71 | 71 |
| income-history periods | 15 | 15 |

- **The two exports differ only in `schemaVersion` and `paydayLog`.** Every other field is byte for byte the same.
- **Home, Budget, Statistics and Journey read exactly the same text before and after.** That covers the period's dates, the rollover-adjusted budget, the savings streak, the six-month trend and the savings rate.

## The test (`client/lib/payday-log.test.ts`)

The same check, in code, on fourteen months at a 27th payday. Identical before and after the migration:
- every past period's start and end (20 periods);
- every entry's period;
- the whole dashboard: rollover, the savings streak (which the history forms, so it's compared, not absent on both sides), income per period, the trend, totals;
- the stored income history.

## Perturbations (`perturbations-run1-20261211.txt`)

8, each red. **Yours, the migration's first entry dated from today,** turns the key check red: every past period's dates, every entry's period, and the whole dashboard.
