# Your prices over time

Owner's ask (23 Dec 2026, "Continue with the improvements"), fifth of the five ideas sent on 21 Dec.

## What a person sees

A section on Statistics, under "Your usual month", called "Your prices over time":

> What your usual categories cost a month: your first three months against your latest three, out of the last 12.
> Groceries: from $100 to $130 a month, up 30%.
> Transport: from $80 to $72 a month, down 10%.
> Utilities: from $20 to $20 a month, about the same.

Each line has a small strip of bars, one per finished period, so the trend shows at a glance (the bars are decoration; the sentence carries the figures). "Month" follows the account's own period word, as "Your usual month" does.

- Fewer than 4 finished periods with entries: "Shows once you have four finished months with entries."
- No usual category yet: "No category shows up in most of them yet."

## Rules

- The last 12 finished periods (the current one is left out, since it isn't over). A period counts only when it has at least one live entry, as "Your usual month" judges a quiet period from one not logged.
- Spending is "Your usual month"'s rule: Needs and Wants by category, live rows, each at its own day's rate, change-backs netted; savings left out.
- A usual category shows up (more than zero) in at least three quarters of the counted periods. "Uncategorized" never shows.
- "From" is the average of the first three counted periods, "to" the average of the latest three (a period without that category counts 0). The change is in whole percent; under 5% either way is "about the same".
- At most 6 categories, the largest "to" first.
- Derived on every call; nothing is stored.

## Tests first

- `client/lib/pricesOverTime.test.ts`: the periods that count, usual categories, the averages and the change.
- `client/components/screens/StatisticsScreen.prices.test.tsx`: the section's sentences.

What's new (2027-01-23): "Statistics now shows how your usual spending has changed over the year."
