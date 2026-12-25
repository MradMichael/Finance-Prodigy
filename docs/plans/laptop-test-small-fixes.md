# Four smaller findings from the laptop test

Owner, 25 Dec 2026: "Build the four fixes". The test of 25 Dec noticed them beside the three in
`docs/plans/laptop-test-fixes.md`. One pull request each, tests first. Merged 25 Dec 2026 on his "Merge all four" (PRs 179-182). None changes stored
data, so no data download is needed. Every sentence quoted here is a draft for the owner's word.

## 1. Payday plan names each bill once

**Found:** a weekly bill was named once per date ("Gym, Gym, Rent"), and "and 3 more" counted dates, not bills.

**Now:** each bill is named once, with how many times it's still due: "Gym (5 times), Rent". "and 2 more" counts bills.
The Bills still due total is the same: it still counts every date.

**Tests:** `lib/paydayPlan.test.ts` and `components/overview/PaydayPlan.test.tsx`.

## 2. The savings percentage says what it's a percentage of

**Found:** Home's Budget card shows "$100 / $600" for Savings, then "4% of this cycle's savings target met so far". The
4% is of $2,500: the $600 plus $1,900 carried over from past cycles. The card didn't say so.

**Now:** a line under that sentence gives the sum: "That target is $2,500: $600 for this cycle, plus $1,900 carried over
from past cycles." When more was saved than planned: "..., less $200 saved ahead in past cycles." With nothing carried,
no line. No figure changes: what's carried over is the budget's own rule (`budgetRollover`).

**Tests:** `lib/savingsTargetNote.test.ts` and `components/FinancialDashboard.savings-target.test.tsx`.

## 3. Home's expected balances use today's rate

**Found:** after a rate change, "Cash LBP (expected)" on Home kept its old dollar value while Net worth, on the same
screen, used the new rate.

**Why it was so:** the line printed `balanceChecks[].expected`, which adds up each entry in dollars at its own day's
rate. Balance Check needs that figure: a check is compared with what was expected on the day it was made, so a rate
change alone never looks like money missing. It was never meant as what the balance is worth today.

**Now:** the line on Home prints the figure Net worth lists for that balance, at today's rate. Balance Check, its alert,
closed cycles and the saved data still use the own-day figure. Balances in dollars read as before.

**Tests:** `components/FinancialDashboard.expected-balances.test.tsx`, which also pins Balance Check's figures.

## 4. Copy on a loan reminder says it copied

**Found:** in Money you lent, Copy put the words on the clipboard and nothing said so.

**Now:** the button reads "Copied ✓" for two seconds, as on the recovery code. When the browser won't copy, a line says
"Couldn't copy. Press and hold the words to copy them."

**Tests:** `components/screens/LentScreen.copy.test.tsx`.
