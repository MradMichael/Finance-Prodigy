# PR #55: Edit entry saves only what was typed (TODO 151, PR 2, 2026-12-09)

The real build of `ad1f745` against the in-memory server. One throwaway account (an `example.invalid` address, masked in every file) signed in on two devices, A and B, in Edge. Each run has its own files, named by part, run, width and time.

**The seed:** five entries this month (Tea; Gym, with a safety-net portion of −30; Books; Milk; Bus pass), plus #54's goal, debt, recurring payment, custom category and trip.

**How a change arrives:** A's Date.now is moved 61 s forward before each return to view, so the app's once-a-minute fetch runs.

**Checked:** `evidence-check.js` found no email addresses, tokens or local paths in the text and exports. The only name is the throwaway "Quartz Nine".

## Flows, at 390 and 1280 (`live-151b-flows-*`, `entry-*.png`, `export-all-*`)

Each flow: B changed an entry while A's Edit entry was open; A came back into view; then A acted.
- **Tea:** B changed the amount to 55. A's open sheet showed 55. A typed only the description ("Green tea") and saved. Both exports: "Green tea", 55.
- **Bus pass:** A typed 25; B saved 22. The line under A's Amount read "Changed on another device to $22.00 while you were editing. Saving keeps yours.", wired to the box. A saved; both exports: 25.
- **Gym:** B detached the safety-net portion. A's sheet showed "+ Link to Emergency fund". A typed only the description and saved. Both exports: "Gym (December)", with the portion still detached (null).
- **Milk, a half-typed date:** A typed "0" over the day (05/12/2026); B changed the date to 07/12/2026.
  - A's day box still showed "0", with the line "Changed on another device to 07/12/2026 while you were editing. Saving keeps yours."
  - A saved with the date still half-typed. Both exports: 05/12/2026, the last whole date A's field held.
- **Books, deleted elsewhere:** A typed a description; B deleted Books. A's sheet closed when A's fetch ran, and A sent nothing afterwards. Both exports leave Books out (deleted entries aren't exported).

Every upload was taken (200) after one refused attempt (409) each; that's TODO 165, not this PR.

## #54's sheets rechecked at 390, with "Saving keeps yours." (`live-151b-recheck-*`, `recheck-*.png`)

For Edit goal, Edit debt, Edit recurring, Categories, Trips and Edit entry: A typed a field and B saved another figure. A's line was then measured, and Save was scrolled to and pressed.

| Editor, field | The line | Its column | Overlaps | Save |
|---|---|---|---|---|
| Edit goal, Target | 3 lines | 150 px, inside | none | in view, on top; saved |
| **Edit debt, Min/mo** | **6 lines** | **97 px, inside** | **none** | in view, on top; saved |
| Edit recurring, Amount | 3 lines | 150 px, inside | none | in view, on top; saved |
| Categories, Name | 3 lines | 214 px, inside | none | in view, on top; saved |
| Trips, Budget | 2 lines | 316 px, inside | none | in view, on top; saved |
| Edit entry, Amount | 2 lines | 308 px, inside | none | in view, on top; saved |

**Edit entry's column with no lines:** 9 rows, every gap 10 px, so an empty line adds no room.

## axe, six themes (`live-151b-axe-*`, `axe-*.png`)

No violations in 42 checks:
- **Edit entry, with three lines showing** (amount, description, category): 6 themes at 390 and 6 at 1280.
- **#54's five editors, each with its line:** 6 themes at 390.

## Also here

- `perturbations-run1-20261209.txt`: the 30 perturbations, each red, with the tests that went red.
- `watcher-page-run1-*.txt`: TODO 148's close-watcher check, run because this PR touches a dialog. It's a bare page in Edge with 30 Backs and no touch. The results are the same as #54's: with the watcher made again after each close (the app's way), 30 of 30 Backs reached the page.
