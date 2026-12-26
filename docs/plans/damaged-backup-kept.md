# A backup ESSA can't read is never replaced without a choice

Found by the browser audit of 26 Dec 2026. Owner, 26 Dec 2026: "Merge test, fix all four".

## What was wrong

A person's copy on the server can be damaged: it's there, and it doesn't open. ESSA refused it when it read it, but it
didn't always read it first, and it forgot the refusal at once.

- **Turning backup on** ("Keep backing up" on Home, the switch on Profile) uploaded without looking at what was there.
  The server takes an upload whose last sync time matches its copy, so the damaged copy was replaced and nothing was said.
- **The next change** did the same. The read on opening ESSA said "Couldn't reach backup" for four seconds, and an entry
  made after it was uploaded over the copy.

The damaged copy may be the only trace of entries another device sent, and support or a later version may still open it.

## The change (client only)

- **Read before the first upload.** Turning backup on reads the server's copy first. It uploads when the copy opens or
  there's none. When the read fails, nothing is uploaded, and the reason is what the person sees.
- **Remember it.** A read that finds a damaged copy marks the account on this device. While the mark stands, no upload
  leaves this device. A read that opens the copy, or finds none, takes the mark off, so a copy another device repaired
  starts working again by itself.
- **Say it, and give the way out.** Home shows a notice that stays, and Profile says the same when the switch is turned
  on. The way out is the person's own: turn backup off, delete the server copy, turn it on again.
- "Reset all data" still replaces the copy: its typed confirm says so.

## Tests first

`lib/damaged-backup.test.ts`, `app/page.damaged-backup.test.tsx` and `app/profile/page.damaged-backup.test.tsx`.
`lib/sync-opt-in.choice.test.ts` counted one request when backup is turned on; the read before the upload makes it two.

## Wording (drafts for the owner's word)

- The notice in `lib/damagedBackup.ts`.
- What's new: "ESSA no longer uploads over a backup it can't read. It tells you, and you choose."

## Not covered

- A damaged copy that no longer opens on a signed-in device is still described as a password matter. The next change
  corrects the words.
- A copy that isn't stored as text the server can read answers with a server error. Turning backup on then uploads
  nothing; a later change on a device whose last sync matches still does.

No server change, no schema change, no data migration.
