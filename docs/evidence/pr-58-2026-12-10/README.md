# PR #58: what an achieved goal says (TODO 155, the display PR, 2026-12-10)

The real build of `5e7b36c` against the in-memory server, in Edge. One throwaway account per run (an `example.invalid` address, masked in every text file). The wide screenshots' sidebar shows it, cut short, because the sidebar prints the account's address. Each run has its own files, named by run, width and time.

**The seed** (`seed-155`): the five kinds of goal.
- **Phone:** met by an entry dated 28/09/2026, typed in on 02/10/2026.
- **Car fund:** met by its opening, no date stored.
- **Old jar:** from before openings (no opening), no date.
- **Wedding gift:** paused, and met by its opening.
- **Laptop:** not achieved.

## The Goals screen (`live-155-run3-390-*`, `live-155-run1-1280-*`, `goals-*.png`)

At 390 and 1280, the same:

| Goal | Its card's last row |
|---|---|
| Phone | "Achieved on 28/09/2026" |
| Car fund | "Achieved from the start" |
| Old jar | "Achieved" |
| Wedding gift (paused) | "Achieved from the start" |
| Laptop | "$300.00/mo needed · 3 mo left · by 01/03/2027", as before |

- No achieved card shows "/mo needed", "mo left" or "by".
- Every row is one line inside its card, overlapping nothing, with no overflow.

## My Finances, Manage, Goals (`myfinances-goals-*.png`)

| Goal | Its dates line |
|---|---|
| Phone | "Added 01/09/2026 · Achieved 28/09/2026" (as before) |
| Car fund | "Added 01/09/2026 · Achieved from the start" |
| Old jar | "Added 01/09/2026" (its "Achieved" chip, as before) |
| Wedding gift | "Added 01/09/2026 · Achieved from the start · Paused 01/10/2026" |
| Laptop | "Added 01/09/2026" |

## The printed report (Profile, "Download as PDF")

| Goal | Tags |
|---|---|
| Phone, Car fund, Old jar | achieved |
| Wedding gift | paused, achieved |
| Laptop | none |

## axe

Both screens in the six themes (switched in Profile's swatches), at 390 and 1280. **None in 24 checks.**

## Perturbations (`perturbations-run1-20261210.txt`)

10, each red.

## Runs that aren't the result

**390, run1 and run2:** a fault in the test script. It looked for My Finances' Goals section with a word boundary after "Goals", but the button reads "🎯Goals5▾" (the count follows). It also skipped anything inside an `<aside>`, where My Finances sits. Their Goals screen and report results match run3's.
