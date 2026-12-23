# Encrypted server backup (end to end)

Owner's pick (23 Dec 2026): "All three", from the ESSA deep dive's top three picks; this is fix 2, "Encrypt the server
backup end to end". This file is the plan only. Nothing is built until the owner says yes to it, because it changes
what is stored on the server, the sync format and three pages that describe the security model.

## What's wrong

With backup on, the copy on the server (`user_sync.dataJson`) is plain JSON: anyone with database access reads every
amount, name and note. The README, the Security page and the Privacy page say so plainly. The reason given there is
that a second device has its own encryption key and couldn't read a copy locked under the first device's key.

## The idea

One **backup key** per account, separate from each device's own key, shared by every device of the account:

- A random 256-bit key, made by the first device that turns backup on.
- The copy is encrypted with it (AES-256-GCM, the same cipher as the device's own storage) before it leaves the device.
- The key itself travels with the copy, **wrapped twice**: once under a key made from the password (and the email as
  salt), once under a key made from the recovery code registered on the server. The server stores only ciphertext and
  the two wrapped keys; it can't open either.
- A new device signing in with the password unwraps the backup key, opens the copy, and keeps the key in its own
  encrypted storage. Recovery with the recovery code unwraps the other envelope.

That keeps every way in that works today: sign in on a new device, recover with the code, merge two devices' changes
(the merge already runs on the device, after the copy is opened).

## What changes

1. **Client** (`lib/crypto.ts`, `lib/syncService.ts`, `lib/auth.ts`):
   - push encrypts; pull, fetch-and-merge and the kept-copy paths decrypt;
   - password change and a new recovery code re-wrap the backup key (both already call `/relink`, which gains the
     new envelopes);
   - the first push from an updated device replaces a plain copy with an encrypted one.
2. **Server** (`routes/sync.ts`, `lib/clientVersion.ts`): stores `{ v: 2, schemaVersion, ct, iv, wrappedPassword,
   wrappedRecovery }`. The schema-version check, which reads the copy today, reads the plain `schemaVersion` field
   beside it. Size limit unchanged. A plain copy (v1) is still read until it's replaced.
3. **Build floor**: raised, so a device still running an older version is asked to update instead of reading a copy it
   can't open. Nothing is ever written in the old format after that.
4. **Wording**: the README, the Security page and the Privacy page say the server copy is now encrypted on the device,
   with what the server still sees (the email, the times, the size, the tokens' hashes).

## Not changed

- The server's own checks (tokens, locks, deletion) and the analytics tables (already not written).
- The weekly encrypted Drive backup of the database: it copies rows, so it copies ciphertext.
- Admin diagnostics, which never read amounts.

## Risks, and what guards them

- **A bug that encrypts with a key no device can open loses the backup.** Guards: round-trip tests for every path
  (push and pull, a second device, recovery, password change, a new recovery code, merge), a fresh Neon backup branch
  before merge, your data download before merge, and a live check on two devices before the old format is retired.
- **Lose both the password and the recovery code, and the server copy can't be opened by anyone**, the same as the
  device's own storage today. The Privacy page already says this for the device; it will say it for the server copy.

## Tests (first, failing)

- lib/crypto: the backup key wrapped and unwrapped by password and by recovery code; a wrong secret fails cleanly.
- lib/syncService: push sends no readable field of the data; pull opens it; a plain v1 copy still opens; merge works
  across two devices with one backup key.
- lib/auth: sign in on a new device; recover with the code; change the password and sign in elsewhere with the new one;
  a new recovery code still recovers.
- server/test: a v2 copy is stored and returned as sent; the schema check reads the outside field; v1 still served.

## Size and cost

The largest of the three: client, server, three pages and many tests, in one PR, likely three to four times the
usage of the bills fix and quick cash logging together (an estimate). Merge waits on your download, a fresh Neon backup
branch and a check on two devices.

## Decisions for the owner's word

1. Wrap the backup key under your password and your recovery code (my pick), or ask for a separate backup passphrase
   (more to remember, no gain in safety for one person).
2. Retire the plain format right after the live check (my pick), or keep reading it for 30 days.
