# A damaged backup isn't blamed on the password

Found by the browser audit of 26 Dec 2026. Owner, 26 Dec 2026: "Merge test, fix all four". Builds on
docs/plans/damaged-backup-kept.md.

## What was wrong

An encrypted backup opens in two steps: the password, the recovery code or this device's kept key opens the backup key,
and the backup key opens the data. When the data was damaged, the first step worked and the second didn't, and ESSA
couldn't tell that from a wrong password.

- Signing in on a new device with the right password said "this password or recovery code doesn't open it".
- A device already signed in said "Sign out and sign in again here", which led back to the same refusal.
- A password reset and a new recovery code blamed the code.

## The change (client only)

When a key that is certainly this copy's doesn't open the data, the copy is damaged, and ESSA says that. A key is certainly
the copy's when it came out of the copy's own lock, or when this device keeps it with the same locks the copy carries.
Everything else is as it was: a wrong password, or a device that needs the password once, says so.

A copy marked as encrypted but missing one of its parts is damaged too. It read as "saved by a newer version of ESSA".

The device then stops uploading over the copy, as for any backup that can't be read. The server accepted the password, so
the sign-in says the password is right.

## Tests first

`lib/damaged-backup.words.test.ts`: signing in, resetting and changing the code against a stand-in server, and the reads.

## Wording (drafts for the owner's word)

- Signing in: "Your password is right, but ESSA couldn't read your backup on the server. It's still there, unchanged."
- A new recovery code: `REGENERATE.damaged` in `lib/recoveryMessages.ts`.
- What's new: "If your backup is damaged, ESSA now says so instead of blaming your password."

## Not covered

- Damage to the password's own lock can't be told from a password that doesn't open the copy. ESSA says the password doesn't
  open it, which is true, and the recovery code still can.
- Nothing here repairs a copy. The person's other device, or an exported file, still has the data.

No server change, no schema change, no data migration.
