# Months to save: count what you're short by

Owner, 24 Dec 2026: "Continue the improvement i will check at the end". Fix 4 of the ESSA deep dive Doc.

## What's wrong

When a price doesn't fit this cycle, Can I afford it? (and the wishlist's button) says how many months of your
savings it takes to put it aside: `ceil(price / monthly savings)`. What's free this cycle already pays part of it, so
the figure is too high. With $200 free, $400 saved a month and a $1,300 price it says 4 months; 3 is right.

## The change

`checkAffordability` uses what you're short by (`shortBy`, already worked out: the price minus what's free, never
less than nothing free) in place of the price. The goals line ("moves your goals back about N months") uses the same
figure. Wording unchanged.

## Tests (first, failing)

`lib/affordability.test.ts`: $1,300 with $200 free and $400 a month is 3 months; with nothing free, the whole price;
short by $10 is one month.

Reads only, no stored data changes, no data download needed.

**Status:** 🟡 Built on `s117/months-to-save`, not merged.
