# Dollar share alert

Owner, 24 Dec 2026: "Continue the improvement i will check at the end". The currencies thread's "alert when your
dollar share drops" idea.

## The change

Home warns, with the other alerts, when less than half of what you own (net worth's Assets) is in dollars: "Only 40%
of what you own is in dollars", to the Currency screen. What you hold in lira loses value each time the rate goes up,
so a falling share is worth knowing. The share counts only assets, at today's rates, and leaves out a currency with no
rate set, as net worth does. No warning with nothing outside dollars.

I chose a fixed line at half, since ESSA keeps no history of the share to tell a drop from; a drop against last month
would need a stored figure, which this batch leaves out. A draft for the owner's word.

## Tests (first, failing)

`lib/dollar-share.test.ts`: under half warns; half or more doesn't; all in dollars, or nothing, doesn't.

Reads only; no data download needed.

**Status:** 🟡 Built on `s127/dollar-share`, not merged.
