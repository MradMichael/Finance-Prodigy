# Net worth lists: a line between rows

Owner (20 Dec 2026), on photos of the Net worth card's "What your assets are" and "What you owe" lists: "These are
misleading".

## What was wrong

Each amount was already in its own item's row. On a laptop-wide card the amount sits far from its name with nothing
between them, so the list reads one row off when seen at an angle, and the bottom amount looked like the total's.

## What changes

- A faint line (the card's own line colour) above every row of the list but the first, so each amount sits in a band
  with its name. The Total row keeps its line.
- Nothing else: same items, same order, same figures.
- What's new 2027-01-09: "Net worth's lists now have a line between rows, so each amount reads beside its name."

## Test

`client/components/net-worth-breakdown.ui.test.tsx`: each item is its own row holding its name and amount, and every row
but the first has a 1px solid line above it.

## Live check (after merge)

1. Open Home on the laptop and tap **Assets** on the Net worth card.
2. Each name and amount share a band, with a thin line between bands.
3. Tap **Liabilities** and check the same, then on the phone.
