# A restore keeps the backup choice

Found by the browser audit of 26 Dec 2026. Owner, 26 Dec 2026: "Merge test, fix all four".

## What was wrong

A restore on Profile, from the server or from a file, keeps this device's own backup choice. When the saved data on the
device couldn't be read, the restore took it for "no choice". ESSA then opened with a box that can't be closed, saying the
person's data had been copied "without asking" and "that was never a choice you made". For someone who had turned backup on
that's untrue, and backup was paused until they answered.

## The change (client only)

- **Read the choice out of the broken record.** One broken entry stops ESSA from trusting the account's figures, but the
  backup choice is a field of its own. When the record opens and the choice in it is whole, the restore keeps it.
- **Ask in words that fit everyone who sees them.** When the record doesn't open at all, the choice is gone with it, and
  the box still asks. It now says that this device has no record of the choice, which is true for that person and for an
  account from before ESSA asked. The answers are the same three.

The choice is never taken from the server's copy or the file. Someone who turned backup off on this device would have it
turned back on.

## Tests first

`app/profile/page.restore-keeps-choice.test.tsx` and `lib/device-backup-choice.test.ts`.
`components/SyncChoicePrompt.test.tsx` expected the old sentence.

## Wording (drafts for the owner's word)

- The box's title: "Keep backing up to ESSA's server?"
- Its first sentence: "ESSA's server has a copy of your data, but this device has no record of you choosing backup, so
  backup is paused until you choose."
- What's new: "Restoring your data now keeps your backup choice."

## Not covered

- The box still says the server can read the copy, as do sign-up, recovery and Profile. That's the audit's own item.

No server change, no schema change, no data migration.
