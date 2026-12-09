# PR #55: Edit entry saves only what was typed (TODO 151, PR 2, 2026-12-09)

**Two rounds.** The first sections below are the build of `ad1f745`, before the owner's three changes. The section "The owner's three changes" is the build of `9722216`, after them. In the first round, the half-typed date was saved as the last whole date it held; that behaviour was replaced.

The real build against the in-memory server. One throwaway account (an `example.invalid` address, masked in every file) signed in on two devices, A and B, in Edge. Each run has its own files, named by part, run, width and time.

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
- `perturbations-run2-20261209.txt`: the 15 perturbations of the owner's three changes, each red.

## The owner's three changes (2026-12-09), the build of `9722216`, at 390 and 1280

The seed adds one entry, "Dune rent", settling the recurring payment's cycle due 15/11/2026 (`seed-151b2`).

### 1. A half-typed date: Save off, "Finish the date to save." (`live-151b-dates-*`, `date-*.png`, `export-dates-*`)

For each date field, A typed "0" into the day box:
- Edit entry's date;
- Edit goal's target date;
- Edit debt's opened date;
- Edit recurring's start, and its end (after choosing "📅 Date");
- the trip's start.

Each time:
- Save was off, and "Finish the date to save." was under the date, describing the day box. The line fits its column on one line and overlaps nothing.
- Once the second digit made the date whole, Save was on and the line was empty.

**On two devices:** A typed "0" into Milk's day box, and B changed the date to 07/12/2026.
- A's day box still showed "0", with Save off.
- Both lines showed: "Changed on another device to 07/12/2026 while you were editing. Saving keeps yours." and "Finish the date to save."
- A finished the date (06/12/2026) and saved. Both exports: 06/12/2026.

### 2. The recurring link's line, always on the page (`live-151b-dates-*`, `link-detached-*.png`)

**Before Detach** on "Dune rent", the region was on the page: empty, with aria-live polite.

**After Detach:**
- It was the same element, still on the page; the "Settles" row was gone.
- The sheet's column kept every gap at 10 px, so the region adds no room.

No screen lets another device move a link to another date: the link only goes to the due cycle, or back off it, and both agree with a detach. So the text arriving in that same region is shown by the tests, not live.

### 3. A row's lines full width under it, each naming its field (`live-151b-rows-run3-*`, `rows-*.png`)

A typed two fields; B changed both; A's fetch brought the change.

| Editor, fields | Lines | Width | Where | Overlaps | Save |
|---|---|---|---|---|---|
| Edit debt, APR and Min/mo | "APR: changed on another device to 12.1% …", "Min/mo: changed on another device to $221.00 …" | 2 lines each, the row's full width (308 px; 334 at 1280) | under the row, not in a column | none | in view, on top; saved |
| Edit goal, Name and Target | "Name: …", "Target: …" | the same | under each row | none | the same |
| Edit recurring, Name and Amount | "Name: …", "Amount: …" | the same | under each row | none | the same |
| Categories, Emoji and Name | "Emoji: …", "Name: …" | 290 px at 390; one line in 700 px at 1280 | under the row | none | the same |

**rows run2 was a fault in the test script.** It's kept, and run3 replaces it:
- In the first theme, A typed the very values it had saved in the step before. React counts that as no change, so no line showed, and that theme's axe check ran without lines.
- The Categories line was measured before it was scrolled into view, so the fixed bottom bar was counted as overlapping it.
- In run3, A's values change each step, each line is scrolled to the middle before it's measured, and the page's fixed bars aren't counted.

### axe, six themes

No violations in 60 checks:
- **Half-typed dates:** Edit entry, Edit debt and the trip, at 390 and 1280 (36 checks).
- **Row lines:** Edit debt and Edit goal, at 390 and 1280 (run3, 24 checks).
