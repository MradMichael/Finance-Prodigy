# Bills logged by hand, counted once

Owner, 24 Dec 2026: "Continue the improvement i will check at the end". Fix 3 of the ESSA deep dive Doc.

## What's wrong

The Payday plan and Can I afford it? take this cycle's spending from Home (so a bill logged by hand is already in it)
and then add every unconfirmed bill before payday (`lib/billsBeforePayday.ts`). A bill paid and logged by hand, not
through Confirm, carries no `recurringId`, so it isn't confirmed and is counted a second time as still to pay. "Left
to spend, a day" and "fits" come out too low by the bill's amount.

## The change

`billsBeforePayday` leaves out a date when the due reminder's rule (`loggedEntryFor`, lib/alreadyLogged.ts) finds an
entry already logged by hand for it: same name, same currency, within half the amount, within half a cycle. Each entry
covers one date at most. Nothing is linked or stored; the reminder's "Already logged" still links it when tapped.

## Tests (first, failing)

`lib/billsBeforePayday.logged.test.ts`: a hand-logged bill isn't counted; a weekly bill's other dates still are; one
entry never covers two dates; another name, currency or amount doesn't match; an overdue bill's first day.

Reads only, no stored data changes, no data download needed.

**Status:** 🟡 Built on `s116/hand-logged-bills`, not merged.
