# Encrypted server backup (end to end)

Owner's pick (23 Dec 2026): "All three", from the ESSA deep dive's top three picks; this is fix 2, "Encrypt the server
backup end to end". Owner, 23 Dec 2026: "Build it" (tests first, stop before merge). Merge waits on his data download,
a fresh Neon backup branch and his yes, because it changes what is stored on the server, the sync format and three
pages that describe the security model.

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

## What changes (as built)

1. **Client, new `lib/backupKey.ts`**: a random backup key seals the copy (AES-256-GCM). The key is wrapped twice,
   under a key from the password and under one from the recovery code (PBKDF2-SHA256, 600,000 rounds, salt
   `essa-backup-v2|<kind>|<email>`, so neither is the sync token the server already sees). The wraps travel inside the
   sealed copy: `{ format: "essa-sealed-v2", schemaVersion: data's + 1000, iv, ct, wraps }`. Each device keeps the two
   wrap keys and the backup key under its own data key (`essa_backup_keys_<id>`), never in the clear.
2. **Client, `lib/syncService.ts`**: push seals, pull opens, so every other caller (merge, restore, kept copies) gets
   the data as before. A copy is sealed only when the device holds both wrap keys, so a forgotten password can
   always still open it. The upload sent as the page goes away carries a copy sealed ahead, or isn't sent.
3. **Client, `lib/auth.ts`**: sign-up, sign-in (local and on a new device), recovery, a new recovery code and a
   password change keep the wrap keys while the secret is in hand; a new device opens the copy with the password typed
   at sign-in, recovery with the code. A new password or code re-wraps the kept key, so the next upload carries it.
4. **Server** (`routes/sync.ts`, `lib/clientVersion.ts`): stores the sealed copy as sent. The schema floor reads its
   outside `schemaVersion`, so older code (which sees a version above its own) stops as for a backup from newer code,
   and can't overwrite it. A plain copy over a sealed one is refused: 409 `sealed_copy`, no lock count. No build floor
   change and no `/relink` change were needed.
5. **A device without the keys yet** (signed in before this change): its plain upload is refused and its read can't
   open the copy, so it stops with one sentence asking for a sign-in there; signing in lifts it.
6. **Wording**: the README, the Security page, the Privacy page and What's new.

**Existing accounts**: a device has the recovery code's wrap key only when the code was made or typed on it after this
change. So an account made before it stays plain until, on one device, the owner signs in with the password (a fingerprint
unlock doesn't pass it) and then makes a new recovery code in Profile; that device then seals the next upload.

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

- `lib/backupKey.test.ts`: the real 600,000 rounds; the code read without dashes or case; wraps open only with their
  own secret; a sealed copy holds nothing readable and its outside version stops older code; never sealed without the
  recovery wrap; a second device opens with the password and seals with the same key; a new password or code re-wraps.
- `lib/syncService.sealed.test.ts`: push seals, or goes plain without the keys; 409 `sealed_copy` stops sync here;
  the leaving upload; pull opens a sealed copy, a plain one as before, a new device's with the password; a wrong
  secret says so; an automatic read that can't open stops sync here.
- `lib/auth.sealed-backup.test.ts`: sealed on one device, opened at sign-in on a second, sealed again there, opened by
  recovery on a third.
- `server/test/sealed-copy.test.ts` and `log-lines.test.ts`: stored and served as sent; replaces a plain copy; a plain
  copy refused with no lock; a lower sealed version refused.

## Size and cost

The largest of the three: client, server, three pages and many tests, in one PR, likely three to four times the
usage of the bills fix and quick cash logging together (an estimate). Merge waits on your download, a fresh Neon backup
branch and a check on two devices.

## Decisions for the owner's word

1. Wrap the backup key under your password and your recovery code (my pick), or ask for a separate backup passphrase
   (more to remember, no gain in safety for one person).
2. Retire the plain format right after the live check (my pick), or keep reading it for 30 days.

**Decisions taken while building, for the owner's word:** 1 as my pick (password and recovery code, no separate
passphrase). 2 is not built: plain copies are still read, which keeps every account that hasn't made a new recovery
code working. Retiring the plain format can come after the live check on two devices.

**Status:** ✅ Merged (PR 160) on the owner's "Merge all eight" (23 Dec 2026), after the Neon backup branch `pre-merge-prs-153-160-2026-12-23`. Live check on two devices still to do.
