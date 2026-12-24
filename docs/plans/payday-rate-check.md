# A rate check on payday

Owner, 24 Dec 2026: "Continue the improvement i will check at the end". Feature 4 of the ESSA deep dive Doc. Its
other half, an old-rate warning for added currencies, is `docs/plans/rate-reminders.md` (its own PR). Rates stay typed
by hand: nothing is fetched.

## The change

In the first week of a cycle (the Payday plan's 7 days), Home shows a card under the Payday plan with one row for each
rate not checked since payday, lira first: "Is the lira rate still L£89,500 per $1?", with Keep it and Change. Keep
it marks the rate as checked now (`confirmCurrencyRate`, as the Currency screen's own button does); Change opens the
Currency screen; Not now hides the card for the cycle, on this device. Nothing shows with no income set.

## Tests (first, failing)

`lib/paydayRateCheck.test.ts` (which rates, when, the question) and `components/overview/PaydayRateCheck.test.tsx`
(Keep it, Change, Not now).

Keep it writes only the check time the Currency screen already writes; no data download needed.

**Status:** 🟡 Built on `s120/payday-rate-check`, not merged.
