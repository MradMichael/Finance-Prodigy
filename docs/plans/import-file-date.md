# The import question gives the file's own date

Found by the browser audit of 26 Dec 2026 (its problem 8). Owner, 26 Dec 2026: "Fix all five".

## What was wrong

Before "Import from file" replaces what's on the device, ESSA asks. The question said "the file you selected (last synced
26/12/2026, 10:00:00)". That time was this device's last sync, not anything about the file, so an old file looked minutes old and
the question understated what would be lost.

## The change (client only)

The question now gives the newest change recorded in the file: "The newest change in the file is from 18/12/2026, 14:03:00.
Anything changed on this device after the file was saved will be lost." A file with no times in it gets no date.

The file doesn't record when it was saved, and the phone's date for a file is when it was last copied. The newest change inside
can't be wrong in the direction that matters: the file was saved then or later.

With backup on, an import asks a different question (`import-replaces-backup.md`), which counts what will be removed and gives
no date, so it was never wrong. It's unchanged, and so is "Restore from database", where the last sync is the right time.

## Tests first

`lib/file-date.test.ts`, and two cases with backup off in `app/profile/page.import-with-backup.test.tsx`.

## Wording (draft for the owner's word)

The two sentences above, and What's new: "Before an import replaces your data, ESSA now shows how recent the file is."

No server change, no schema change, no data change.
