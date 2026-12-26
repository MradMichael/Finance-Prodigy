# With backup on, a restored file is what you get

Found by the browser audit of 26 Dec 2026. Owner, 26 Dec 2026: "Merge test, fix all four".

## What was wrong

"Import from file" said "Data restored from file". With backup on, ESSA then opened, fetched the server's copy and merged it
back in. Every newer entry returned, while a balance kept the file's older figure, so the result was neither the file nor
what was there before.

With backup off, or not yet chosen, the import left this device's last sync time in place. Turning backup on afterwards
uploaded the file over the server's newer copy, and nothing was said.

## The choice, and the one built here

Two things could make the words true:

1. **The file replaces everything** (built): this device, the backup and the person's other devices end up as the file has it.
   It's what the button and its question already said, and what the owner decided for a restore after a reset (sessions 3
   and 4: the restore wins).
2. **The file is combined** with what's there. Nothing is ever removed, but nobody can go back to an earlier state either.

Because the first takes things out of the backup, the question comes after ESSA has looked, and says how much goes.

## The change (client only)

With backup on, an import:

1. reads the server's copy. If it can't be reached or read, nothing changes and the reason is said;
2. asks, with the number of entries and other items that aren't in the file and will be removed, where from, and how to keep
   a copy of what's there now. Cancel changes nothing;
3. stores the file here, with a deletion recorded for everything the file lacks, so another device's next merge removes it
   too. An entry another device has never sent is new to the backup and is kept;
4. replaces the backup. If that fails, the message says so, and the next opening finishes it.

A balance normally keeps its later check when two devices merge. A device that hasn't changed the balance since its last sync
now takes the restored one instead; without that, a second phone would have put the newer figure back.

With backup off or not chosen, an import changes this device only, as before. It now also forgets the last sync, so turning
backup on later combines the two and says what differs, instead of replacing the backup.

## Tests first

`server/test/restore-file.test.ts` (two devices, the app's own code against the real server app),
`app/profile/page.import-with-backup.test.tsx`. `app/profile/page.restore-choice.test.tsx` imported with backup on and no
server; it now has one.

## Wording (drafts for the owner's word)

The question and the messages in `lib/restoreFile.ts`. What's new: "With backup on, importing a file now replaces your backup
too, and says first what goes."

## Not covered

- Another device keeps its own month-by-month history (net worth, income, rates) for months the file doesn't have.
- An entry another device changed since its last sync, and that the file also holds, is settled by the later change, as always.
- Undoing a restore: the way back is the copy the question suggests downloading first.

No server change, no schema change, no data migration.
