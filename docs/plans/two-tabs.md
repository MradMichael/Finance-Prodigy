# Two open tabs keep each other's changes

Found by the laptop's deep dive on 18 Dec 2026 (DD-04). Owner's word the same day: "Do all three" (this was item 3).

## What was wrong

ESSA keeps the account as one encrypted copy in the browser. Each save encrypted the tab's whole copy and wrote it
over the stored one, and nothing told a tab that another had saved. With two tabs open on one account (or the
installed app on a computer beside a browser tab), the tab opened earlier wrote its older copy over everything the
other tab had saved since. With backup on, a later merge with the server could bring some of it back; with backup off
it was gone, and nothing said so. The phone app has one web view, so it isn't affected.

## The change (client only)

- **A save checks first.** Each tab remembers the stored copy it last read or wrote. If the stored copy has changed
  since, another tab saved, and the save combines the two before writing: the same merge two devices use
  (`mergeFinancials`), with this tab's last copy as the common starting point, so each side's own changes win where
  only that side made them. Fields that merge doesn't cover (the backup choice, for one) take the other tab's value
  when only the other tab changed them.
- **One writer at a time.** Where the browser has Web Locks, saves from all tabs take turns. Without them, a save
  checks the stored copy again just before writing and starts over if it changed.
- **The screen catches up.** Home listens for another tab's save, and for its own save that took one in, and shows
  the combined copy.
- **A newer ESSA in another tab.** If the stored copy was written by a newer version, the older tab doesn't write
  over it: the save is refused with "ESSA was updated in another tab. Reload this page to keep making changes."
- When nothing else saved, a save writes exactly what it was given, as before.

## Tests first

`lib/two-tabs.test.ts`: each tab adds an entry (both stay); another tab's income and backup choice survive a save
here; a second save built on the older copy still keeps the other tab's entry; a late read doesn't lose it either; a
removal in the only open tab stays removed; a newer copy is not written over; the watcher hears another tab's save
and this tab's combining save, and nothing else.

## Not covered

- An account deleted in another tab: the next save here writes the copy back, as today.
- Signing in pulls the server's copy and saves it in place of the stored one, as today.
- A same-item edit in both tabs is settled the way two devices' edits are, and its notice speaks of "another device".

No server change, no schema change, no data migration.
