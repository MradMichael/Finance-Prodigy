# PR #56: Push removed; Merge off while backup is off; Merge with no backup uploads (TODO 153, 2026-12-09)

The real build of `08729bd` against the in-memory server, in Edge. One throwaway account (an `example.invalid` address) on devices A and B, and C, a third sign-in that reads the backup (it signs in from it, or restores from it) and exports it. The address is masked in every text file; Profile's screenshots show it, because Profile prints the account's address. Each run has its own files, named by part, run, width and time.

**The seed:** Tea 40, Books 25 and Milk 5 among five entries this month, with a goal, a debt, a recurring payment, a custom category and a trip.

**How a change arrives:** B's Date.now is moved 61 s forward before it comes back into view, so the app's once-a-minute fetch runs.

**Checked:** `evidence-check.js` found no email addresses, tokens or local paths in the 22 text files. The only name is the throwaway "Quartz Nine".

## Profile (`live-153-flows-*`, `profile-*.png`)

At 390 and 1280:
- The Advanced section holds two buttons, "⇄ Merge" and "⬇ Restore from database". There's no Push button anywhere on the page.
- H, the last resort, sits under Merge, inside its column, overlapping nothing: 5 lines at 390 (308 px) and 3 at 1280 (430 px).
- **Backup off:** Merge is disabled, described by F2's line ("Merge is off while backup is off. Turn backup on to merge with your backup."). The line takes 2 lines at 390 and 1 at 1280, overlapping nothing.

## D1's path, the last resort (`live-153-flows-*`, `d1-*.json`)

1. B changed Tea to 55 and deleted Books; both were uploaded.
2. A, which hadn't fetched them, turned backup off with "Turn off and delete the server copy" (deleted, 200), then on. A said "✓ Backup is on. Your data has been copied to the server." (push 200).
3. **The backup was A's copy:** Tea 40, Books 25, Milk 5 (C's export).
4. **B's next sync:** B's fetch, then B's upload (409, merged, 200). The result was as the plan states:
   - B's deletion came back to the backup: Books is gone again.
   - B's already-synced edit was replaced on B by A's version: Tea 40, on B and in the backup.

The same at 390 (run 2) and 1280 (run 1).

## F1, the switch's line (`live-153-flows-*`, `f1-*`)

1. A turned backup off, keeping the copy.
2. B changed Milk to 7, uploaded.
3. A turned backup on. The upload was refused, and the line read "Backup is on, but the first upload failed: Your backup has changed since this device last synced. Use Merge to combine the two. It will retry after your next change." It took 3 lines inside its column, overlapping nothing.
4. A's Merge then combined the two: "✓ Merged. Nothing new from your other device." A's copy afterwards had Milk 7.

## D2, no backup (`live-153-d2-*`, `d2-*`)

On a fresh server:
1. B turned backup off with "Turn off and delete the server copy".
2. A's Restore said "✗ There's no backup on the server yet, so there's nothing to restore." It took 2 lines at 390 and 1 at 1280, overlapping nothing.
3. A's Merge said "✓ There was no backup on the server, so this device's copy is now your backup." (pull 200, push 200).
4. The backup was then A's copy (C's export), the same as A's own.

## axe, six themes (`live-153-axe-*`, `axe-*.png`)

Four states of Profile, each in the six themes (switched in place by Profile's swatches), at 390 and 1280:
- backup off, with F2's line and H;
- the switch's line with E;
- Restore with no backup;
- Merge with no backup.

**No violations in 48 checks.**

## Perturbations (`perturbations-run1-20261209.txt`, `perturbations-run2-20261209.txt`)

- Run 1: 16, each red.
- Run 2: 3 on H after the owner's two additions (the old ending back, caveat 3 removed, caveat 3 moved first), each red.

## H after this run

Before merge, the owner added two things to H (commit `05c53f1`, after the build checked here):
- the second sentence ends "at their next sync, so anything they added or deleted comes back.";
- a last sentence: "The recovery code that restores your backup becomes this device's."

Their words and their order are pinned by the Profile test. The page wasn't checked live again, so the line counts above are for the two-sentence text.

## TODO 148's watcher check (`watcher-page-run1-*.txt`)

The same as #55's, line for line.

## Runs that aren't the result

- **flows, run 1 at 390: a fault in the test script.** It looked for B's Delete on the Transactions screen; the entries list with a Delete per row is on My Finances. D1 stopped there, and so did D2's last read. Kept; run 2 replaces it.
- **flows, run 2 at 390: D2 met the server's copy limit.** It said "✗ Too many requests. Please wait a few minutes and try again." (push 429).
  - The server allows two new copies per address in 15 minutes (SEC-05). The run had made two already: the sign-up, and D1's delete-and-on.
  - That's the plan's caveat 4, seen live: a delete-and-on followed by Merge's no-backup upload within 15 minutes, from one address, can meet it.
  - D2 then ran on its own fresh server (`live-153-d2-*`). Run 2's D1 and F1 results stand.
