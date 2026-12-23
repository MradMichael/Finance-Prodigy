# Can I afford it? (a new section)

Owner's ask (21 Dec 2026): "Can you work on all and suggest a new section in the app that might be beneficial", then,
on the three ideas: "Build everything till the end". This is the first of the three, the one picked first.

## What it is

A new screen in the menu, **Can I afford it?**, after Projections. You type a price, pick dollars or lira, and say
whether it's **one payment** or **every month**. ESSA answers in one plain sentence and shows the figures behind it.
Nothing is saved: it reads your data and changes none of it.

## One payment

- **Free this cycle** = what's left of this cycle's income after spending and saving (Overview's "Left after spending
  and saving") minus the recurring bills still due before the cycle ends (every one before the next payday, overdue
  ones included: `lib/billsBeforePayday.ts`, docs/plans/bills-before-payday.md; until 23 Dec 2026 this read Overview's
  "Renewing soon" rows, which stop 7 days ahead). Mid-cycle, the left-over alone would count money the rent still
  needs.
- **Fits**: the price is at most what's free. "Yes. It fits in what's left this cycle." with what's left after it.
- **Save for it first**: it doesn't fit and you save something each month (Budget's savings target). "Not from this
  cycle. You'd need to save for it first." with how many months of your monthly savings it takes, and, when you have
  goals, that saving for it first moves them back about that long.
- **No plan**: it doesn't fit and nothing is set aside each month (no income or no savings share). "Not from this
  cycle, and nothing goes to savings each month yet."
- **From your safety net** (shown whenever a safety net target is set): how many months of essentials it covers now
  and after the price, or that it doesn't hold enough.

## Every month

- **Your usual month** = income minus spending and saving, averaged over your last three finished cycles that had
  income (the cash flow chart's figures). With none finished yet, this cycle's figure, named as such.
- **Fits**: "Yes. After your usual month you'd still have $X left."
- **Only by saving less**: the gap is at most your monthly savings. "Only if you save less: $S a month would become
  $S2." Goals then move more slowly.
- **Doesn't fit**: "It doesn't fit: you'd be $X short each month, even after saving nothing."
- Always: what it costs a year, and its share of your income.

## Rules

- Lira is converted at your current lira rate (the same rate the rest of the app uses today).
- No income set: the screen asks for it in Setup, like Projections, and shows no verdict.
- Whole dollars on screen, as on Overview.

## Storage

None. No schema change, no server change, nothing in the backup.

## Tests (first, failing)

- lib/affordability.test.ts: each verdict for one payment and every month, bills still due counted, the safety net
  lines (covers, doesn't cover, no target), no savings, no income, lira converted, usual month from finished cycles
  only, fallback to this cycle.
- components/screens/AffordScreen.test.tsx: in the menu after Projections; typing a price shows the sentence; the
  monthly switch; nothing is saved (onChange never called); no income shows the Setup line.
- Wiring: loaded on first use and preloaded like the other screens.

## Wording (drafts for the owner's word)

Title "Can I afford it?", subtitle "Check a price against your month before you spend.", the verdict sentences above,
and the What's new line: "New: Can I afford it? Type a price and see what it does to your month."

## Size

One PR: lib/affordability.ts, components/screens/AffordScreen.tsx, the menu and page wiring, What's new, two test
files. Nothing merged without the owner's yes.

## Not in this PR (for the improvements list)

- A "Can I afford it?" button on each Wishlist item that opens this screen with its price filled in.
- Goal-by-goal new dates from the Projections plan (this screen gives one "about N months" line instead).
