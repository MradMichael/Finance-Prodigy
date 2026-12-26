# Saved data ESSA can't read is never replaced

Found by the audit of 25 Dec 2026. Owner's word the same day: "Fix that one too".

## What was wrong

ESSA keeps the account as one encrypted record in the browser. When that record opened but something in it couldn't be
read (one broken entry, an upgrade step that failed, text that isn't an account), `loadData` answered with an empty
account. Home showed zeros, and the next save wrote the empty account over the real one. Reproduced with made-up data:
a 43 KB record became 1 KB, and nothing was kept. With backup off that was the only copy. In three of the five cases
tried, opening ESSA was enough: the load's own write-back replaced the record.

A record that doesn't decrypt was already safe: it stops with "ESSA couldn't open the data saved in this browser."

The same reading had two more ways in: a second tab merged its data with the "empty" record and wrote the result, and a
server backup that wasn't an account's copy was taken for an empty one, merged, and uploaded over.

## The change (client only)

- **Refuse, don't guess.** `loadData` stops with `DATA_UNREADABLE` when the record isn't JSON, isn't an account's copy,
  has a broken row in a main list (entries, goals, debts, recurring, cards, assets, accounts), or fails an upgrade step.
  Nothing is written. Home, Profile and every action that needs the data already handle a load that stops.
- **Keep before replacing.** A restore from the server or a file keeps the original under its own key first, as it
  already did for a record that doesn't decrypt. The save itself now checks too: a record this tab never read and that
  can't be read is kept before it's replaced, and if it can't be kept, nothing is replaced.
- **A second tab** refuses the save instead of merging with a record it can't read.
- **Nothing unreadable is written.** A copy ESSA couldn't open again (a damaged export file, say) isn't stored.
- **The server's copy.** `pullFromServer` refuses a backup that can't be read, so it's not restored, merged or uploaded
  over. The server isn't changed.
- **A way forward.** Home says what happened and links Profile. Profile offers "Download the original", the record
  exactly as saved, beside the restores that were there. A kept copy that still can't be read says so and stays.

An account with nothing saved still opens empty, and an older record that can be read is still upgraded and saved.

## Why one broken entry stops the whole account

Setting the broken entry aside and showing the rest was the other choice. In a money app every total would then be wrong
with nothing on the screen to show which, a new entry or a balance check would be made against the wrong figure, and the
next save and backup would make the gap permanent. Stopping costs a visit to Profile; a wrong balance costs trust in all
of them. The original stays whole, so an update that can read it brings everything back.

## Tests first

`lib/unreadable-data.test.ts`, `lib/unreadable-backup.test.ts`, `lib/unreadable-data.recovery-code.test.ts`,
`app/page.unreadable-data.test.tsx` and `app/profile/page.unreadable-data.test.tsx`. `lib/localData.test.ts` had one test
that expected the empty account for damaged storage; it now expects the refusal.

## Not covered

- The device's list of accounts (`essa_users_v1`) has the same weakness: if it can't be read it's taken for empty, and a
  sign-up then replaces it, along with the keys that open each account's data. A separate change.
- Someone with no backup and no exported file has the downloaded original and an account that stays closed until ESSA can
  read it.
- A broken row in a smaller list (wishlist, categories) opens as before; the screen that lists it may fail.

No server change, no schema change, no data migration.
