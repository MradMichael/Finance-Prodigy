# Formula audit fixes — plan

**Source:** the "ESSA formula audit" doc (14 Dec 2026): 61 formulas checked, 14 fixes listed.
**Approved:** the owner chose "All 14 fixes" on 15 Dec 2026.
**How:** one behaviour per PR, tests first (RED before GREEN), each PR merged by the owner before the next starts.

## Order and status

| # | Fix | Severity | Status |
|---|---|---|---|
| 2 | A finished goal's monthly share goes to the next goal in the goal plan | Medium | Merged (PR 107) |
| 3 | The debt-free date uses a steady monthly figure, not 30% of what is left so far this period | Medium | Merged (PR 110) |
| 4 | A capped bill schedules its last, smaller payment | Medium | Merged (PR 115) |
| 11 | The savings score counts only saving that income covered (overspend shows) | Medium | Merged (PR 117) |
| 12 | The Spent card shows its exact share of income and what's left after saving | Low | Merged (PR 118) |
| 13 | The encouragement line uses the owner's own savings target and doesn't cheer while overspending | Low | Merged (PR 119) |
| 14 | The health line "Savings rate" is named "Savings against target" | Info | Merged (PR 123) |
| 5 | A lira or other-currency balance adds up in its own currency | Low | Merged (PR 126) |
| 6 | Goals "paid this period" uses each payment's own day's rate | Low | Merged (PR 127) |
| 7 | Home names a currency with no rate that leaves an entry or bill out of this period's totals (entries already use their own day's rate; owner chose this version on 18 Dec) | Low | Merged (PR 128) |
| 8 | Custom split: Needs can't go above 90%, so Savings keeps its 5% floor | Low | Merged (PR 131) |
| 9 | Money rounding gets half cents right (1.005 rounds to 1.01) | Low | Merged (PR 134) |
| 10 | Safety-net % and goal % never show below 0 | Low | Merged (PR 135) |
| 1 | A first payday set mid-month applies at once when nothing is logged before this period, never a 56-day period (owner chose "Apply at once" on 19 Dec) | High | In review |

## Default choices (the owner can change any of them in review)

- **Fix 2:** a goal still takes no more than its own monthly need (what meets its target date), so a freed share speeds up only goals that were short. Making goals finish as fast as possible is the separate "fastest" view.
- **Fix 3:** the extra debt payment comes from the budget's monthly saving room, not from what's left on the day you look.
- **Fix 11:** saving counts toward the score only up to what's left of income after spending; the rest is named as overspend.
- **Fix 1:** for an account whose period started this month, the new payday applies from this period, so the period runs from the old start to the day before the new payday.
