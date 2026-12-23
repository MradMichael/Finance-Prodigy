# No-spend days

Owner's ask (23 Dec 2026, "Continue with the improvements"), fourth of the five ideas sent on 21 Dec.

## What a person sees

On Day by day, one line under the two figures at the top:

- This period: "No-spend days: 6 of 9 so far. 6 in a row, up to yesterday."
- An earlier period: "No-spend days: 3 of 4. Longest run: 3 days."

The second sentence shows only for a run of 2 days or more. No line when no day counts yet (the first day of a period, or a period before the first entry).

## Rules

- A no-spend day is a day of the period where Day by day's total, planned payments included, is zero or less (a change-back alone is still no spending).
- Days that count: days already over, from the account's first entry on. Today doesn't count until it's over, and neither does a day still to come.
- "In a row, up to yesterday" is the run of no-spend days that ends yesterday. An earlier period gives its longest run instead.
- Derived from Day by day's own figures (`lib/dailySpend.ts`); nothing is stored.

## Tests first

- `client/lib/noSpendDays.test.ts`: the count, the days that count, the run and the longest run.
- `client/components/screens/DailySpendScreen.no-spend.test.tsx`: both sentences on the screen.

What's new (2027-01-22): "Day by day now counts your no-spend days."
