# Passwords take five times the work to guess

Owner, 29 Dec 2026: "Start with security". The first of four; the others are `change-password.md`,
`other-devices-sign-out.md` and `lock-kept.md`. Merge waits on his yes.

## Now

A password is stretched with 120,000 rounds of PBKDF2-SHA256 before anything made from it is stored, on the device and on
the server. The encrypted backup's key already takes 600,000, the figure OWASP recommends. This brings the rest to 600,000.

## On the server

The app proves the password with a token made from it, and the server stores that token's hash. A second, strong token is
made **from the first one**, with 480,000 more rounds, so:

- any device that's signed in can make it, fingerprint unlock included, without asking for the password again;
- a guess at the password costs both steps, 600,000 rounds.

The app sends both. The server checks what it holds, and once the first token is proven by an upload it keeps the strong
one's hash alone, in the same column with `v2:` in front. No table or column changes. A password reset stores the strong one
at once.

An app from before this, on an account that has moved, is answered as an out-of-date app is today: "Reload ESSA to update
it". Its data stays on the device, and nothing counts toward the lock. It can still reset a password with the recovery code.

## On the device

The password's stored hash, and the lock on the device's data key, are remade with 600,000 rounds the next time the person
signs in with the password. Both say how many rounds they took; one that doesn't took 120,000. They change in one write, after
the new lock has been opened and matched, so a sign-in cut short leaves the old pair working. The data key itself doesn't
change, so no data is encrypted again.

## In four pull requests, in this order

1. The server understands the strong token. Nothing sends it yet.
2. The app sends it.
3. The app can open a device lock that names its rounds. Nothing writes one yet.
4. The app writes them.

1 and 3 come first so that 2 or 4 has something under it that already reads what it writes. Once 2 is live, undoing 1 would
turn every moved account away until it's back; undoing 2 leaves moved accounts told to reload. Fix forward instead.

## Not changed

- Recovery codes stay at 120,000 rounds. A code is 80 random bits, which no number of guesses reaches.
- A device lock moves only at a sign-in with the password. A phone that's always opened by fingerprint keeps the old one.
- On an account from before recovery codes, the data key itself was made from the password, with 120,000 rounds. Moving it
  means encrypting that device's data again: on the list for the owner, not built.
- A copy ESSA kept of data it couldn't open keeps the lock it had.

## Tests

`server/test/strong-token.test.ts`, `server/test/log-lines.test.ts`; then `client/lib/strong-token.test.ts`,
`server/test/strong-token-devices.test.ts` (the app's own code against the real server), `client/lib/device-lock.test.ts`.
