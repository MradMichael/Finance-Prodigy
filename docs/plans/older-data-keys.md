# Older accounts get a data key that isn't made from the password

Owner, 30 Dec 2026: "Older accounts next". From the list in `stronger-passwords.md`. Merge waits on his yes.

## Now

Each device locks its data with a data key. Since 4 July 2026 that key is random. An account made before then kept the key
it had, which was made from its password with 120,000 rounds (`migrateLegacyEnvelope`). So on that device:

- a guess at the password can be tried on the data itself, at 120,000 rounds, whatever the lock around the key takes;
- **changing or resetting the password doesn't change the key**, so an old password still opens the data;
- the Security and Privacy pages' "never derived directly from your password" isn't true.

This is each device's own copy. The server's copy has a key of its own. A device that joined by signing in, or started
again from the backup, made a random key and isn't affected.

## The move

A new random key, and everything the old one locked is locked again: the data, the last sync's fingerprints, the clash
notices shown, the backup keys and the recovery token. The new key is locked under the password and under a recovery code.

The old recovery code can't be used again: locking a key under it takes the code itself, which ESSA doesn't have. So the
move happens where a new code is being made and the password is there:

1. the first sign-in of an account that never got a recovery code (it's given one then), and a password reset on the device;
2. for everyone else, when they ask for it in Profile: they type their password and save a new code. Home says so.

When the backup's code came from another device, that code stays the account's code and no new one is shown: a second code
would be refused at a reset while the backup exists.

An account counts as older when it was made before 11 July 2026 (a week after the change, for apps that updated late) and
its row has no `dataKeyId`. One counted by mistake gets a new random key in place of a random one, which harms nothing.

## Never locked out

The account's row carries the new key before anything it locks is written:

| Step | Written | Cut short here |
|---|---|---|
| 1 | the row, with `nextDataKey`: the new key's two locks, and the new key locked under the old one | the old key opens everything; the next sign-in drops `nextDataKey` |
| 2 | nothing: each item is locked again in memory, opened and compared | the same |
| 3 | in one go, with nothing awaited: the data, the rest, then the row with the new locks | the next sign-in sees that the data opens with the new key, and finishes the row |

- The data is written first. If storage refuses it, nothing has changed. What comes after it can be made again.
- Step 3 only runs while the data and the row are still the ones step 2 read; otherwise step 2 starts over.
- While `nextDataKey` is there the new key is only as well locked as the old one. It's there for a moment, or until the next
  sign-in after a crash.

## Elsewhere on the device

- **Another tab** still holds the old key. Its row says the key has another id (`dataKeyId`), so the tab is signed out: it
  writes nothing, and its unsaved change is refused with "Your session has ended".
- **Fingerprint unlock** holds the old key too. It's refused, goes off, and the password opens the app. Profile says so.
- **An older version of ESSA** opens the data after the move with the password or the code: the two locks are the ordinary
  ones. Only a move cut short in the middle of step 3 needs this version.
- **Kept copies** of data that couldn't be opened stay as they are, with the old locks written beside them where they had
  none, so the password they were locked with still opens them.
- Other devices and the backup aren't touched by the move itself. A new code replaces the backup's, as in Profile today.

## In four pull requests, in this order

1. The app understands a moved account, and one cut short. Nothing moves yet.
2. The move, where a code is being made anyway.
3. Profile's button and Home's note.
4. The Security and Privacy pages.

1 is first so that 2 and 3 can be undone and leave something that reads what they wrote.

## Tests

`client/lib/data-key-reader.test.ts`; `client/lib/data-key-move.test.ts`; `client/lib/stronger-key.test.ts`,
`client/components/StrongerKey.test.tsx`, `server/test/data-key-devices.test.ts` (the app's own code against the real
server); `client/app/security/page.data-key.test.tsx`.
