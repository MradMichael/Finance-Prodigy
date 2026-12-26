# A new lira rate leaves closed cycles as they were

Found by the browser audit of 26 Dec 2026 (its problem 9). Owner, 26 Dec 2026: "Fix all five".

## What was wrong

An entry in lira is worth what it was at its own day's rate. The rates are kept in a dated log and, by cycle, in a history. A
day before both had no rate, so ESSA used today's: every new rate changed what that day was worth.

It happens when an account's first entries are older than its first recorded cycle, as when someone types last month's
spending on their first day. In the audit a L£2,685,000 entry of 5 Dec went from $30.00 to $26.85, and the closed cycle's Spent
from $733 to $730, when the rate went from 89,500 to 100,000.

## The change (client only)

When the rate is changed, ESSA first records what every earlier day reads now: from the start, as another currency's first rate
already is, and from the first day of each cycle in the history. Then it adds the new rate from today. No earlier day changes.

A cycle from before the history now takes its recurring lira bills, and a late close its rate, from the same dated log.

## Figures already changed

Not corrected. ESSA can't tell which older rate was right for a day it had no rate for. From the next rate change on, those
figures stay where they are now.

## Tests first

`lib/rate-keeps-the-past.test.ts`, with the audit's own amounts. `lib/plan-j.first-edit.test.ts` and
`lib/plan-j.rate-log.test.ts` list the log's entries, so each gains the one from the start.

## Not covered

- Someone who starts with the wrong rate and corrects it later: entries from before the correction keep the old rate, as
  entries of the current cycle already did.
- A person's other phone on an older version adds no such entries until it updates.

No server change and no schema change: the log is the one there is.
