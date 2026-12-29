# The wrong-password limit survives a restart

Owner, 29 Dec 2026: "Start with security". The last of four. Merge waits on his yes, and so does the database step.

## Now

The server counts wrong passwords per account, makes an account wait after several, and lets an address that signed in lately
through (owner, 18 Dec 2026, "Recent sign-ins through"). It keeps all of that in memory, so a restart starts it again.

## What it does

The same limit, with the same figures, kept in a table of its own, `sign_in_guard`. Memory still answers; each account and
address is read from the table once after a start, and written when a count changes or once a day when an address signs in.

- One row per account and one per address of an account. The key is a hash made under `LOG_EMAIL_KEY`, which isn't in the
  database, so the table alone can't be matched to an email or an address. No backup row is read or changed.
- Rows go after a day (wrong tries) or 30 days (addresses), and with the account when its backup is deleted.
- If the table isn't there yet, the database fails or the key isn't set, the limit works in memory as it did. A sign-in never
  fails because of it, and the server's log says `sign_in_guard_unavailable`, once a minute at most.

## Going live

1. Merge, with the day it goes live in `client/lib/legalDates.ts` (the privacy page says what the table holds). The build doesn't run migrations, so nothing in the database changes, and the limit goes on in memory.
2. Run the migration `20261229080000_add_sign_in_guard` on production, on the owner's yes: one new empty table, no existing
   table touched. The server finds it within a minute; no restart needed.
3. After a sign-in, the table has a row. None means `LOG_EMAIL_KEY` isn't usable on the server.

To undo it, drop the table: the server goes back to memory.

## Tests

`server/test/lock-kept.test.ts`. The limit's own tests are unchanged. The migration was run on an empty PostgreSQL 16 after
the ones before it, not on a copy of production.
