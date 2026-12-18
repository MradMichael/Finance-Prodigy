# A stranger can't lock the owner out of their backup

Found by the laptop deep dive, 18 Dec 2026. Owner's ask: "Do all three" (the server security fixes). Owner's pick of
the design, same day: "Recent sign-ins through".

## What was wrong

SEC-07 locks an account's credential checks after six wrong tries, for 1 to 15 minutes, and while locked refuses the
right password too. The count was per account only, so anyone who knew an email address could lock it, and one wrong
request per lock kept it locked: the owner couldn't pull, back up or recover.

## The change

- `server/src/lib/accountLimit.ts`: counts per account (as before) and per account and client address. A client
  address that gave the account the right credentials in the last 30 days is "known": it gets through the account's
  lock and is held only by its own wrong tries, counted the same way (five free, then 1, 2, 4, 8, 15 minutes). Every
  other address meets the account's lock, so the guess limit SEC-07 set stays.
- A success clears the address's own count, and the account's count only when the account isn't locked, so the
  owner signing in during an attack doesn't hand the guesser fresh tries.
- `server/src/routes/sync.ts`: pull, push, relink and delete pass the client address (`lib/clientKey.ts`, the key the
  other limiters use).
- Everything is held as hashes, in memory; a restart clears it, as before.
- Tests first: `server/test/account-lock-known-devices.test.ts`. The SEC-07 tests are unchanged and pass.

No client change, no schema change, no data change, no What's new line (nothing a person sees unless they're being
guessed at).

## What it doesn't fix

- A phone on a network it hasn't signed in from in 30 days still meets the lock while someone is guessing.
- After a server restart no address is known until it signs in again.
