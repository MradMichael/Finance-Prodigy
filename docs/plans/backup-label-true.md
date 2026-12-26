# "Backed up" only when it's backed up

Found by the browser test of 26 Dec 2026. Owner, 26 Dec 2026: "Continue".

## What was wrong

The line at the foot of My Finances read only whether backup is switched on. So it said "Saved in your browser · backed up
to ESSA's server" in the moments before an entry was sent, after an upload failed, and after backup had stopped on the
device.

## The change (client only)

With backup on, the line says one of these:

- "Saved in your browser · backed up to ESSA's server": this device's copy is the one it last sent or received.
- "Saved in your browser · not backed up yet": something here hasn't reached the server.
- "Saved in your browser · backup has stopped on this device": the server refused this device's password, the backup is from
  a newer ESSA, or the data is too large. The notice at the top says which.
- "Saved in your browser", while it's being checked.

With backup off it reads "Saved in your browser", as before.

## How it knows

An edit marks the copy as owed until an upload lands with nothing newer waiting. When nothing is owed, the copy is compared
with the record of the last sync (`isBehind`, the check a sign-out makes), so an entry left unsent before a reload still
reads "not backed up yet". The comparison runs only while My Finances is open.

No schema change, no request to the server, and nothing about when a backup is sent changes.

## Tests first

`app/page.backup-label.test.tsx`, and the line itself in `components/InputPanel.no-reset.test.tsx`.

## Not covered

After a reload, the record of the last sync doesn't cover saved cards, closed cycles or the currency list. A change to only
those, left unsent, reads as backed up until the next sync, which ESSA makes when it opens.
