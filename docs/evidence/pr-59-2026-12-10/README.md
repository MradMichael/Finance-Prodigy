# PR #59: an achieved date stored only by what achieves the goal (TODO 155, D2, 2026-12-10)

The real build of `cd74eb7` against the in-memory server, in Edge. One throwaway account per run (an `example.invalid` address, masked in every text file). The seed is `seed-155`'s five goals.

**What was done:**
1. **Car fund,** met by its opening with no date, was renamed "Car savings" in Edit goal.
2. **Laptop,** short of its target, had its target lowered to what's saved ($300).
3. The account's data was downloaded ("Download my data") and the two goals' `achievedAt` read. The file itself is deleted: it holds the throwaway address. Only those two fields are kept in the results.

**At 1280 (`live-155d2-run1-1280-*`) and 390 (`live-155d2-run2-390-*`), the same:**

| | Its card's row | Its stored date in the export |
|---|---|---|
| Car savings, renamed | "Achieved from the start" | none (before D2, the rename stored that day) |
| Laptop, target lowered to what's saved | "Achieved on 10/12/2026" | `2026-12-10`, the day the save met it |

**Perturbations** (`perturbations-run1-20261210.txt`): 5, each red.

**No axe run:** nothing new shows on screen. The sentences are #58's, checked there in the six themes.

**Run that isn't the result:** 390's run1 has the same results, but its closing screenshot failed. The script was still on Profile, which has no app navigation. Run2 replaces it.
