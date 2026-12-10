# PR #57: the upload sent as the page goes away (TODO 137, 2026-12-09 and 2026-12-10)

The real build of `af753a1` (the code; later commits add evidence only) against the in-memory server, in Edge. One throwaway account per run (an `example.invalid` address, masked in every text file). Each run has its own files, named by part, run, width and time.

**The server, for the check** (a throwaway test file, never committed): the real app, with four controls.
- **Asleep:** the next sync request waits 20 s before it's handled, as a server waking up does; then it's awake.
- **A log of every push:** its flags (`existingOnly`, a recovery token or not), its size, its answer and its timing. Never its data.
- **A drop of the backup copy,** as another device's "Turn off and delete the server copy" would.
- **A read of the stored copy:** whether it's there, its wishlist names, whether a recovery hash is registered.

**The page:**
- Its network is slowed to a phone's: 300 ms latency and 30 KB/s up (100 KB/s in two of the large account's runs, below).
- What it heard as it went and what it sent (`keepalive` or not, bytes) are kept in its storage, so they survive the close.

**Each case:** one edit (a wishlist item), then, within the 2.5 s, the tab closed or the page hidden.

**Hidden, as the page sees it.** Edge's headless mode never hides a page. Minimizing its window, another tab in front and the lifecycle states all leave it "visible" (`probe-hidden-run1-20261210.txt`). So the page is told it's hidden, and hears the event. That drives the build's own listener and upload. What a browser itself does to a hidden page (a phone freezing it) isn't shown here.

## The small account (5 entries; an upload of about 4 KB)

At 390 (`live-137-main-run2-390-*`) and 1280 (`live-137-main-run1-1280-*`), the same results:

| Case | What was sent | The server | The backup |
|---|---|---|---|
| Awake, closed | One upload, `keepalive`, `existingOnly`, no recovery token. The page heard `pagehide`, then hidden. | 200 | holds the edit. The next open uploads nothing. |
| Awake, hidden | The same, at once. | 409 (out of date: see below), then the page, still here, merged and uploaded: 200 | holds the edit |
| Asleep (20 s), closed | The same | 200, answered 20 s later, the page long gone | holds the edit. The next open uploads nothing. |
| Asleep (20 s), hidden | The same | 409, answered 20 s later, after the app had stopped waiting (15 s) | not yet: the retry, below |
| No backup on the server, closed | The same | 200 `{ ok: false, notFound: true }`: nothing created | not there. The next open uploads nothing. The next edit's ordinary upload creates it, with a recovery hash, holding both edits. |

**The 409s:** the previous case's upload landed after its page had gone, so this device never recorded it, and its next upload stated an older copy. That's TODO 165's pattern: refused once, then merged. Nothing is lost.

**The asleep-and-hidden case, followed to the end** (`live-137-retry-run1-390-*`):
1. The "aren't backed up yet" notice showed.
2. The 1-minute retry was refused once (409), merged, and uploaded (200).
3. The backup holds the edit, and the notice went.

**axe:** Home in the six themes, at 390 and 1280. **None in 12 checks.** Nothing new shows on screen; Home is where the status shows.

## The large account (2,005 entries; an upload of 489,213 bytes, about 478 KB of 1,024 bytes, over the 60,000-byte line)

**At 100 KB/s up** (`live-137-large-run2-390-*`, `live-137-large-run1-1280-*`), the same at both widths:

| Case | What was sent | The server | The backup |
|---|---|---|---|
| Closed | One upload, an ordinary request (over the line) | 200 | holds the edit |
| Hidden | The same, at once | 409, then the merge: 200 | holds the edit |
| No backup, hidden | `existingOnly`, an ordinary request | 200 no copy, then the ordinary upload at once: 200, created | there, with a recovery hash, all 2,005 entries |

**Closing landed though the request wasn't `keepalive`.** Edge delivered a request already under way when the page went. Browsers don't promise that, and the plan didn't count on it; a phone that ends a page mid-upload may not.

**At 30 KB/s up** (`live-137-large-run1-390-*`, kept):
- Closing landed, as above.
- Hidden, and hidden with no backup: nothing reached the server. At 30 KB/s (30,720 bytes a second) its 489,213 bytes need about 16 s, past the app's 15 s wait.
- Every upload of this account fails at that speed, with this change or without it. That's an existing limit, logged as TODO 169. This run is why the large account's other runs use 100 KB/s.

## How long Edge keeps a request after the page has gone

Not measured by this setup. The site's own proxy holds a request once its body has arrived, so a closed page's upload reaches the server even while the server is waking (20 s, above). What's shown is that the body arrives in full after the page has gone. How long Edge itself would wait for an answer isn't shown.

## Perturbations (`perturbations-run1-20261209.txt`)

18 in the app and 2 in the server, each red. Number 12, the sign-out guard, went red once its test was added (commit `af753a1`).

## Sizes (`measure-137.js`, `measure-137-run1-20261209.json`)

The upload's size by number of entries, plain and gzipped, on synthetic accounts shaped as the app makes them. These are the plan's figures.

## Runs that aren't the result

- **main, run1 at 390** (`live-137-main-run1-390-*`): its hide cases didn't hide. Minimizing leaves a headless page visible, so those uploads were the ordinary 2.5 s ones. Run2 replaces it. Its close and no-backup cases match run2's.
- **large, run1 at 390, at 30 KB/s:** kept as the finding above (TODO 169).
