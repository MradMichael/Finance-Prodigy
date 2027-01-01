# The entry form says what its savings target is made of

Audit of 25 Dec 2026, 2.7. Owner, 31 Dec 2026: "Fix the three figures".

## What's wrong

Log an entry, on Savings, shows "Monthly savings target (20% of $2,000)" beside the amount to save. The amount is right, and
the words aren't: it's a share of this cycle's whole income, a gift or a bonus included, plus what past cycles left short or
less what they saved ahead. After a $300 gift it reads "20% of $2,000" beside $460. "Monthly" is also wrong for a cycle that
runs from payday to payday.

## The change

Words only; no amount changes.

- The label is "Savings target this cycle" ("this month" when payday is the 1st).
- Under it: "20% of this cycle's $2,300 income."
- With something carried over: "20% of this cycle's $2,300 income is $460, plus $100 carried over from past cycles.", or "less
  $60 saved ahead in past cycles.", the words Home's Budget card uses.

In whole dollars, so the parts add up to the total shown. The percentage is the one the amount is worked out with.

## Tests

`lib/savings-target-words.test.ts`, `components/inputpanel/EntrySection.savings-target.test.tsx`. Reads only: no stored data,
schema or server change. The wording is a draft for the owner's word.
