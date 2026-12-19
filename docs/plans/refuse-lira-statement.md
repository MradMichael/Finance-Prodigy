# A statement that looks like lira is refused, not imported as dollars (DD-15, part A)

Found by the laptop's deep dive, 18 Dec 2026 (DD-15), planned by its fix plans the same day. Owner's word, same day: "Go
with your picks" (refuse; don't offer "import as dollars anyway").

## What was wrong

Statement import writes every row as dollars (`ImportStatement.tsx`), and the parser never reads a currency. A lira
statement would import L£4,475,000 as $4,475,000, which is under the $100M cap, so nothing stopped it. Whether Neo
issues lira statements, and in this layout, is still the owner's open question (Q16).

## The change

- `looksLikeLiraStatement(transactions)` in `lib/statementImport/currencyGuess.ts`: true when the median purchase is
  5,000 or more. A card purchase in lira is almost never under L£5,000 (about $0.06), and a dollar card statement whose
  middle purchase is $5,000 isn't realistic; the median keeps one big dollar payment, such as rent, from tripping it.
- Import: after the statement is read and before choosing the card, a lira-looking statement stops on the error step
  with one sentence, and nothing is imported: "These amounts look like Lebanese lira. ESSA can only import dollar
  statements for now, so nothing was imported."
- Tests first: `lib/statementImport/currencyGuess.test.ts` and `components/ImportStatement.lira-statement.test.tsx`.
- No What's new line: nothing changes unless someone imports a lira statement (whatsNew.ts's own rule).

No schema change, no data change.

## Not in this change (part B, after Q16)

Importing a lira statement properly: reading its currency from the header, writing rows as lira, matching duplicates
and the closing balance in that currency. Planned once a real lira statement's layout is known.
