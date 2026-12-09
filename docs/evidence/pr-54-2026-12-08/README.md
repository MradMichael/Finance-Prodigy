# PR #54: the edit sheets save only what was typed (TODO 151, PR 1, 2026-12-08)

The real build on the in-memory server. One throwaway account is open on two devices, A and B, with a fresh server for each part and width (the sync limit). The seed has a goal, a debt, a recurring payment, a custom category and a trip.

Before each return to view, A's clock for `Date.now` is moved 61 s forward, so the app's once-a-minute fetch limit doesn't hold the run up. Edit times use the real clock.

**Flows: the result is flows run2 at 390 and flows run1 at 1280.** In each, A opens an editor and B changes the record. A comes back into view, its fetch runs, and A types one other field and saves.
- **Goal:** B changed the target to 1,500 and added a contribution of 200.
  - A's open sheet then showed Target 1,500 and Saved 300.
  - A typed only the name and saved.
  - Both devices kept A's name, B's target and the contribution, with no correction entry.
- **The goal's line:** A typed Target 1,800, then B saved 1,600.
  - A's sheet showed "Changed on another device to $1,600.00 while you were editing." under Target, and the box is described by it.
  - A's Save wrote 1,800, as typed.
- **Debt:** B's Min/mo 200 showed in A's open sheet. A typed APR 11. Both devices: APR 11, minimum 200.
- **Recurring:** B's end date (01/06/2027) showed in A's open sheet. A typed the amount 600. Both devices: 600 dollars, ending 2027-06-01.
- **Category:** B's rename to "Pets" showed in A's open editor. A changed the usual type to Wants. Both devices: "Pets", Wants.
- **Trip:** B's budget 1,500 showed in A's open form. A typed the name "Lisbon and Porto". Both devices: that name, budget 1,500.
- **The final state** is in `export-all-*` (one export per device). There were no console errors.
- **Found, not caused by this PR** (it changes no sync code): every device's first upload after another device's change is refused once (409), then fetches and goes through. Logged as TODO 165.

**flows run1 at 390: a fault in the test script, not the app.** It waited for B's upload but took a refused one (409), so A fetched before B's change was on the server. The goal step passed; the steps after it showed nothing.
- Run2 waits for an upload that was taken (200), logs every upload's and fetch's answer, and fetches on both devices before each step.

**axe: axe run1 at 390 and at 1280.** In each of six themes, each of the five editors was checked with the line showing: A typed a field, then B saved a different figure.
- No violations in any of the 60 checks (30 at each width).
- Screenshots are in Ledger and Ivory.

**TODO 148's close-watcher check (`watcher-page-run1-*.txt`):** run because this PR touches dialogs. It's a bare page in Edge 158 with 30 Backs and no touch.
- With a watcher made again after each close (the app's way), 30 of 30 reached the page, as before, so the browser's limit hasn't come.
- The phone check that goes with it is the owner's: Edit debt, change the name, Back five times with no touch; the sheet should stay.
