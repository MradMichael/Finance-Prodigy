# A wrong recovery code can't empty an account that has no backup (DD-14)

Found by the laptop's second audit pass, 18 Dec 2026 (DD-14, High). Owner's word, same day: "Add it to that task"
(the server security fixes task, which he started with "Do all three").

## What was wrong

Backup is off unless the person turns it on, so an account can have no server copy. On the recover page, a code that
doesn't open this device's key falls back to the server. `/relink` had a branch for "nothing registered": it
registered whoever asked and answered 200 without checking any code, writing a row holding `{}`. The app then pulled
that `{}`, asked "replace your local data with your account on the server?", and on yes saved an empty account over
the person's data. The old record was kept, but only opens with the password they had forgotten.

The same branch let anyone claim an address with no copy (new device, any code), and it created rows outside the
copy-creation limit (SEC-05), so `/relink` could claim addresses about 50 times faster than push.

## The change

- Server, `/relink`: no row, or a row with neither hash, writes nothing and answers 404 `{ code: "no_copy" }`. It
  isn't counted toward the account lock. Push stays the one way a copy is first registered, under the copy limit.
- Client, `relinkSync`: that answer is `noCopy: true`.
- Client, `auth.ts`:
  - code opened this device's key: `noCopy` counts as done (nothing on the server to move);
  - code didn't open it (and a new device): `noCopy` is "Invalid recovery code." / "No account found…"; no pull, no
    replace, the kept copy is dropped;
  - regenerating a recovery code: `noCopy` keeps the new code on this device only, as the probe's "none" case does.
- Tests first: server `relink.test.ts` (no copy, neither hash, no copy-limit place used, no lock) and the log-line
  event; client `syncService.test.ts`, `auth.test.ts`, `recovery-keeps-record.test.ts`.
- One What's new line, a draft for the owner's word.

No schema change, no data change. An app still on an older build gets the 404 as a plain error and stops, so it
can't empty anything either.

## Not in this change

- Profile's kept copy still opens only with its old password; trying the kept recovery envelope with a code is
  left as an option.
- The per-account lock that a stranger can hold on any address is the next PR on this task.
