# Setup's Income history shows each cycle's own dates

Owner's report, 17 Dec 2026: "i changed the date to 26 everything was changed what I wanted to change is the current
cycle the previous should be locked". Owner's word on the fix, same day: "Fix it".

## What was wrong

Changing the payday keeps past cycles on the day they had (the payday log, `paydayOf`). Every screen labels a cycle
from that log, except Setup's Income history list, which labelled every past cycle with the day chosen now
(`cycleStartDayOf`). So after a change to the 26th, past cycles there read "26 … – 25 …" while Home, History and the
reports still showed them starting on the 27th. The saved data was right; only that list's labels were wrong.

## The change

- `SetupScreen.tsx`: the Income history list labels each cycle with `paydayOf(financials)`.
- Tests first: a log with past cycles on the 27th and this cycle on the 26th; a change still waiting for the next
  cycle; and a plain account with no log (labels unchanged).
- One What's new line, a draft for the owner's word.

No data change, no schema change, no server change.
