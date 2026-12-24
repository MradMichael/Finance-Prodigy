# Gain or loss from rate changes, since payday

Owner, 24 Dec 2026: "Continue the improvement i will check at the end". The currencies thread's "monthly exchange
gain or loss line". Rates stay typed by hand: nothing is fetched.

## The change

Under the Net worth figures on Home, one line says what the rate changes since payday did to what you hold in lira and
your other currencies: "Since payday, rate changes took $6 off what you hold in LBP." Each net worth item outside
dollars is priced at payday's rate (the rate log, `rateOnFor`) and at today's; the difference is summed, a debt
counting the other way. No line when no rate moved, or nothing is held outside dollars. A draft for the owner's word.

I chose payday over the calendar month, since ESSA's months are pay cycles everywhere else.

## Tests (first, failing)

`lib/rateGainLoss.test.tsx`: the figure for an asset and for a debt, nothing without a change, the line, and the line
on Home.

Reads only; no data download needed.

**Status:** 🟡 Built on `s126/rate-gain-loss`, not merged.
