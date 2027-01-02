# Year plan

Owner, 2 Jan 2027: "Build the new page", from the plan he was shown that day. Nine pull requests, one behaviour each, stacked
in this order. Parts 1 to 8 go live together, on his own yes, so two screens never disagree; part 9 can follow.

| Part | What | What people notice |
| --- | --- | --- |
| 1 | The sums for 12 pay cycles | nothing |
| 2 | Projections counts minimum debt payments while the safety net fills | corrected dates |
| 3 | The plan is saved, synced, exported and reset with the rest | nothing |
| 4 | The page, filled in from what ESSA knows | the page |
| 5 | Order, amounts, and changes from a month | the plan is theirs |
| 6 | Short cycles, and what slipped | two new lines on top |
| 7 | Payday plan, Day by day and Can I afford it? follow the plan | the same amounts everywhere |
| 8 | Projections shows the year plan's dates | one new column |
| 9 | What if | the last section |

Without a year plan, every other screen stays as it is.

## What the person sets

- **Living money** for a pay cycle, in dollars. ESSA suggests the average of the last three finished cycles, with bills, debt
  payments and savings taken out. With none, it's the Budget's Needs and Wants less the next cycle's bills and debt payments.
- **The order** of the pots: goals, the safety net and debts in one list.
- **Amounts, where wanted:** a set amount for a pot, and expected pay, each from any cycle on.

Pay, payday, bills, balances, minimums and rates come from the account.

## How a cycle is worked out

1. Its pay, less the bills dated in it, the minimum debt payments and the living money.
2. Pots with a set amount are filled first, in order.
3. What remains goes to the first unfinished pot with no set amount, then to the next. With none of those left it goes to the
   pots with a set amount, in order, but never to one set to nothing. When every pot is ready it's spare, and said so.
4. A cycle that can't pay its bills, debt payments and living money is short by that much, and nothing goes to the pots.

**This cycle** uses what happened: pay that came in, bills paid and still due, what's already saved. Living is the larger of the
plan's amount and what was spent. So what's left to spend is the Payday plan card's own figure.

**The year adds up** when no cycle is short and every goal is ready by its own date: with the pay of a cycle that starts on that
date or before. A goal due after the last cycle isn't judged.

### Counted once

- A bill under a debt's name pays that debt, in place of its minimum (`lib/debtPaymentsDue.ts` has the same rule).
- A bill with its own savings goal (`lib/yearlyCosts.ts`) is paid from the goal, and from pay only for what the goal lacks.
- Bills come from `lib/billsBeforePayday.ts`, the Payday plan's own list, over the whole year: end dates, totals, payments made
  early and overdue dates all hold.
- A payment typed by hand under a bill's or a debt's name is that payment, not living money.
- Paid on a debt past its minimum this cycle: put in its pot.

### Choices made

- A typed pay is everything that cycle brings, gifts included. More coming in than was typed counts.
- Interest is a month's for each cycle, as in the payoff (`lib/debtEngine.ts`, which both use). This cycle's is counted until
  something is paid on the debt.
- Every amount is in dollars at today's rate; a pot's set amount is in its own currency. A currency with no rate is left out and
  named, and so are paused, deleted and incomplete goals.
- A debt with its rate or minimum missing can't be a pot; a minimum it does have is still paid.
- A pot that isn't in the saved order comes after those that are: the safety net, debts from the highest rate, goals by date.

## Part 2: Projections while the safety net fills

With the safety net first, Projections started the debts from today's balance at the later date, as if no minimum were paid in the
meantime. A $2,000 card at 18% with a $50 minimum, after 8 months of safety net: $1,831 is owed by then, not $2,000, and the
plan's $600 on top clears it in 3 months, not 4. Dates after the debts moved with it. A minimum that doesn't cover the interest
makes the balance grow meanwhile, and that counts too.

`simulateDebtPayoff` takes how many months only the minimums are paid, and counts from today. A minimum that's freed meanwhile
goes to the other debts, as in the rest of the payoff. A debt its minimums clear before its turn has its own date and takes none of
the plan's time.

## Part 3: where the plan is kept

`yearPlan`, in the account's own data: encrypted on the device, in the backup, in "Download my data", and cleared by a reset, like
the rest. Nothing changes on the server or in the database.

- It's one setting, saved whole, with its own time. The later change wins when two devices changed it, and the notice says so in one
  sentence. The record of it says that the plan changed, never what it holds.
- Changing the income, a bill or a goal on one device never undoes a plan saved on another.
- A first sync on a new device keeps the only plan there is.
- The plan holds amounts and pots' ids, no names. A pot that's deleted is passed over.

**Schema 21.** Nothing moves: a copy at 20 opens as it was, with no year plan. A copy saved at 21 can't be read or written over by an
ESSA from before: the server refuses the older upload and that device says to reload.

**Going live, for a person's devices.** Each device updates when ESSA is reloaded. Until then an older one keeps working on its own, and
once another device has saved at 21 it stops syncing and says "Reload ESSA to update it". Its own changes wait on it and merge after
the reload. A file saved by the new ESSA can't be imported into the old one. Going back to the ESSA before isn't possible once a copy
is at 21: to undo, the page is hidden and the version stays.

## Part 4: the page

"Year plan", in the menu after Yearly costs. It saves nothing: until the person has a plan of their own it shows the suggested one.

- **On top:** whether the year adds up; if not, how many cycles are short and how many goals are late.
- **This cycle:** its pay split into fixed payments, savings and debts, and living money. The parts come to the pay.
- **Where it goes, in order:** each pot with what goes in this cycle, what it holds of its target (or what's owed) in its own
  currency, and the cycle it's ready in.
- **Month by month:** the 12 cycles, each opening to its figures, with the payments that end and what they free.
- **Below:** where the living money comes from, and what's left out, by name and reason.

A cycle has its name from `cycleLabel`: "May 2027", or its days when payday is in the month. The wide menu's rows close up by 2 px
on a short window, so 22 screens still fit at 800 px.

## Part 5: changing it

"Change the plan" opens an editor above the page. The page shows every change at once, whether the year still adds up included, and
nothing is stored until Save.

- **Living money**, with ESSA's suggestion beside it.
- **The order:** one place up or down. A pot that isn't on the page (ready, paused, deleted) keeps its own place for when it's back.
- **Amounts:** for a pot, in its own currency, or expected pay; from a cycle on, or for that cycle only. "Only" is kept as the
  amount and, in the next cycle, what held before. Listed as the person made them, each with Remove.
- **Remove the plan**, after a yes: ESSA goes back to its suggestion.

Changes in cycles now past that a later one replaced are dropped at the next Save. Someone with no salary in Setup can type the pay
they expect.

## Part 6: short cycles, and what moved

- **Short cycles** are named on top: "Mar 2027 is $400 short." Up to three each have a line; with more they're counted and the first
  is named. Goals that won't be ready by their own date are named the same way.
- **"Keep this plan"** saves the plan (the suggestion becomes the person's own) with the cycle each pot is to be ready in. Later the
  page says "Nothing has moved.", or "Trip: Jun 2027, planned for May 2027", sooner or later. Pressed again, it keeps the new months.
- A pot that wasn't to be ready in the year kept hasn't moved when a later month comes into view; it has when it's ready within that
  year. One that's done, paused or deleted since says nothing.
- Changing the plan doesn't touch the months kept.

`yearPlan.kept`: the day, the last cycle shown then, and a cycle for each pot.

## Part 7: the other screens follow it

Only once the person has saved or kept a plan. `followedPlan` (`lib/yearPlanFollowed.ts`) gives each screen the plan's figures:

- **Payday plan card:** the plan's pay for the cycle, and "Still to save" is what the plan still puts away, with the names of where
  it goes. Left to spend is then the living money left, plus what's over, less what's short.
- **Day by day:** this cycle's budget is the pay less what's saved and still to be. So Left per day is the card's amount a day, and the
  calendar's darker days go by the same budget. Earlier cycles keep the Budget's percentage.
- **Can I afford it?**, and the same question on a wish: one payment goes by what the plan leaves free this cycle. Every month goes by
  the average of the next 11 cycles, so yearly bills count for their share.
- **Budget, and Home's Budget card**, keep their percentages. The Year plan page says how far its savings are from the Budget's.

The safety net's target, the health score and the savings target shown while logging an entry stay as they are.

## Part 8: Projections beside it

With a year plan, the safety net, the debts and each goal on Projections show the plan's date beside the dates for the amount being
tried: the cycle, and how many months that is from now, this one counted, as Projections counts them. A debt-free date is the last
debt's. What isn't ready in the year shown says so.

"Freed money goes to" isn't offered then: the year plan's order decides. In the amount being tried it goes to the goals, as by default.

`lib/yearPlanAgrees.test.ts` holds the two to each other: the same amount a month, in the same order, takes the same number of months
for the safety net, the debts (after a safety net too) and the goals in Projections' fastest view. Two differences stay, and are on
purpose: the year plan moves to the next pot within a month, where Projections starts on the next one; and with a goal's set amount,
what's over can bring it in sooner.

## Part 9: What if

The last section of the page: the living money over by an amount in every cycle, one pot that costs more, or both. It says whether the
year still adds up, what stands in the way if not, and which pots move, in the words the page has for a kept plan. Nothing typed there
is saved, and it isn't there while the plan is being changed.

A debt that costs more is more owed, at its own rate; its minimum stays.

## Files and tests

- Part 1: `lib/yearPlanWalk.ts` (the cycles, plain figures), `lib/yearPlan.ts` (reads the account), `lib/yearPlan.test.ts`.
- Part 2: `lib/debtEngine.ts`, `ProjectionsScreen.tsx`; `lib/debtEngine.test.ts` and the screen's own tests, whose dates change on purpose.
- Part 3: `lib/localData.ts`, `syncSeen.ts`, `syncMerge.ts`, `syncService.ts`; `lib/year-plan-saved.test.ts` (older copies, two devices, reset, a
  saved file, encrypted and readable backups).
- Part 4: `components/screens/YearPlanScreen.tsx`, `lib/yearPlanWords.ts`, with a test beside each; `other-screens.languages.test.tsx` reads the
  page in French and Arabic for every account there, each month opened.
- Part 5: `components/screens/YearPlanEditor.tsx`, `lib/yearPlanEdit.ts` with its test; the page's own test has the editor.
- Part 6: `lib/yearPlanEdit.ts` (`keepPlan`, `movedSince`), `lib/yearPlanWords.ts`, and their tests.
- Part 7: `lib/yearPlanFollowed.ts`; `lib/yearPlanFollowed.test.ts` holds the three screens to one figure on five accounts, and to the old ones
  without a plan; each screen's own test has a case with a plan.
- Part 8: `ProjectionsScreen.tsx`, `readyTogether` in `lib/yearPlan.ts`; `ProjectionsScreen.year-plan.test.tsx`, `lib/yearPlanAgrees.test.ts`.
- Part 9: `YearPlanWhatIf.tsx`, `lib/yearPlanWhatIf.ts`, `more` in `yearPlan`; `lib/yearPlanWhatIf.test.ts`, `YearPlanScreen.test.tsx`.

Made-up figures only, here and in the tests. The wording in all three languages is a draft for the owner's word.
