# Rate reminders: an old rate, for every currency, and a check on payday

Owner, 24 Dec 2026: "Continue the improvement i will check at the end". Feature 4 of the ESSA deep dive Doc ("rate
check on payday"), with the currencies thread's "rate reminders" idea. Rates stay typed by hand: nothing is fetched.

## Part 1: old-rate warning for added currencies (this PR)

Home warns when the lira rate hasn't been checked in 14 days ("LBP rate hasn't been updated in 20 days", to the
Currency screen). A currency you added (euro, dirham) gets the same line, with the same 14 days and the same screen:
"EUR rate hasn't been updated in 20 days". Keeping the rate as it is or changing it on the Currency screen stops it.

## Part 2: a rate check on payday (its own PR)

On payday, Home asks once for each of your rates: "Is the lira rate still L£89,500 per $1?" with Keep it and Change.
Keep it marks the rate as checked today (`confirmCurrencyRate`, as the Currency screen's own button does); Change opens
the Currency screen. It asks again next payday, and not on a day the rate was already checked.

## Tests (first, failing)

Part 1: `lib/rate-reminders.test.ts`. Part 2: `lib/paydayRateCheck.test.ts` and the card's component test.

Both read the rates' existing check times and write only what the Currency screen's own buttons already write; no
data download needed.

**Status:** 🟡 Part 1 built on `s119/rate-reminders`, part 2 on `s120/payday-rate-check`, neither merged.
