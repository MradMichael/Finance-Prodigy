# Weekly recap

Owner's ask (23 Dec 2026, "Continue with the improvements"), third of the five ideas sent on 21 Dec.

## What a person sees

A card on Home, "Last week", from Monday until he hides it or the week ends:

> Last week, 14/12/2026 to 20/12/2026
> You spent $310.00 day to day.
> That's $45.00 less than your usual week ($355.00).
> Planned payments, kept apart: $1,200.00.
> [Hide until next week]

When last week is within 5% (or $1) of the usual week: "About the same as your usual week ($355.00)." With fewer than two earlier full weeks: "Once you have a few full weeks, ESSA will compare them." The planned line shows only when there were planned payments.

## Rules

- Weeks run Monday to Sunday, on this device's days. "Last week" is the full week before this one.
- Spending is Day by day's rule: Needs and Wants, live rows, each at its own day's rate, change-backs netted; savings, income, transfers and debt payments are not counted. A row with no rate on its day is left out.
- Rows in planned categories (Day by day's list) are kept apart, so a fee doesn't hide the trend.
- The usual week is the average day-to-day spending of up to 8 full weeks before last week, counting only weeks that start on or after the account's first entry. It needs at least 2 such weeks.
- No card when the account's first entry is after last week's Monday (no full week yet).
- "Hide until next week" stores this week's Monday on this device (`essa_weekly_recap_hidden`). No stored-data change.

## Tests first

- `client/lib/weeklyRecap.test.ts`: the weeks, the rule, the usual week, the cases with no card.
- `client/components/overview/WeeklyRecap.test.tsx`: the card's sentences and the hide button.

What's new (2027-01-21): "New: a Last week card on Home compares last week's spending with your usual week."
