# The browser audit's small problems

Found by the browser audit of 26 Dec 2026, in its list of smaller problems. Owner, 26 Dec 2026: "Yes, do both" (the five fixes
live, and these small ones built). Six pull requests, one group each. No server change, no schema change, and nothing already
saved is rewritten. The wording is a draft for the owner's word.

## 1. Balances in their own currency, in full

- Close a cycle: a lira or euro account asked for lira or euros under an expected amount in dollars only. It now says
  "expected about L£10,000,000 ($111.73)". The gap is still worked out in dollars, as before.
- The reconciliation showed a euro balance in dollars and a lira one in lira. Each now reads in its own currency.
- "Last checked: $454.5", an asset's value and a statement's "$1107.86" are written like every other amount.
- A balance correction's row read "$0.00", since it moves no money. It shows how far it moved the balance: "+$1,200.00".

Tests: `components/balances-in-full.test.tsx`.

## 2. Cash counted once, and cash below zero said

- A dollar Cash balance offered "Lira you have now" beside a separate lira cash balance. Lira entries already belong to that
  balance (`cash-double-count.md`), so typing the lira again counted it twice. The box is offered only when no lira cash
  balance exists, in Balance Check and when closing a cycle.
- Cash below zero raised nothing in Needs attention, though Net worth asks for a recount (`cash-recount.md`). It now has one
  line, which opens Balance Check. It takes the place of that balance's "doesn't match what you logged".

Tests: `components/cash-checks.test.tsx`.

## 3. An entry that isn't dated today says so

Log an entry keeps the last date typed, so several entries from one day don't need it again. But the next entry landed on that
day with nothing said: three meant for today went to 22 Dec, in the cycle before.

- The date is still kept. While it isn't today, a line under it says "This entry is dated 22/12/2026, in an earlier cycle." (or
  "not today."), with "Use today".
- "Logged Bakery, $5.00, on 22/12/2026." after saving one.

Tests: `components/entry-date.test.tsx`.

## 4. One name for a period

- My Finances' list said "This month", and Budget "This month vs target", where every other screen says cycle. Both follow the
  payday now: "This cycle", or "This month" with the payday on the 1st.
- The lira's rate history went by cycle and another currency's by calendar month. Both go by cycle.
- After a payday change a chart's axis mixed "Oct ’26" with "1 Nov". When one cycle on it isn't a calendar month, each shows its
  first day.
- On a phone the cash-flow chart could drop a cycle's label to save room. It draws all six, a little smaller.

Tests: `components/cycle-labels.test.tsx`.

## 5. Data that can't be read, and the copies kept of it

- Home's message says Profile can restore your backup, but that button sat in Profile's closed "Advanced" section. The section
  is open when the data can't be opened or read. The grey loading blocks behind Home's message are gone.
- An import ESSA refused still kept a copy of the unreadable data each time. A refused import keeps none, and the same data is
  kept once however often a restore is tried.
- Kept copies say the time as well as the day, and the text covers data that opens but can't be read, where the password
  isn't what's wrong.
- "Same as Restore from database above" under Import from file pointed at a hidden button. The line now says what an import
  replaces, the backup included.

Tests: `app/page.unreadable-blocks.test.tsx`, `app/profile/page.unreadable-data.test.tsx`,
`app/profile/page.kept-copies.test.tsx`, `lib/keep-unreadable.test.ts`.

## 6. Small words, labels and ways out

- Money you lent: "Paid back" has a Cancel. "Press and hold the words" was a phone's instruction on a computer; the line fits
  both now.
- Reopening a cycle asks without "--" in its text. It keeps the browser's own question box, as every other question in ESSA does.
- Goals: "Add one in My Finances" is a button. It opens My Finances on Manage with Goals open.
- Sign-up's last message goes once something is typed, so it no longer stays beside the browser's own.
- The README says product analytics are on by default, as the app and the Privacy page do.
- For a screen reader: My Finances is the page's main part, and a date's month and year boxes have names.
- The wide menu's rows close up on a short window. All 21 screens fit at 800 px, where the last five needed scrolling.

Tests: `components/small-words.test.tsx`, `app/sign-up/page.stale-error.test.tsx`, `readme-matches-code.test.ts`.

## Looked at and left

- Home's "(expected)" shows whole dollars where Balance Check shows cents. The whole dollars are chosen so that the lines add up
  to the total on the Net worth card (`net-worth-row-lines.md`).

## The owner's to choose, not built

- A payday moved from the 1st to the 26th makes the cycle before it 55 days long, judged against one salary.
- Euros, or any added currency, in Money you lent and in Can I afford it?
