# A comma typed as the decimal mark reads as one

Owner's word, 18 Dec 2026: "Fix the comma bug now", after the laptop deep dive found that a comma typed as a
decimal point was read as a thousands separator.

## What was wrong

Phones set to a French or Arabic region show a comma, not a point, on the decimal keypad. Every amount box
removed every comma before reading the figure, so "12,50" was saved as 1,250 and a rate typed as "0,92" as 92.

- The amount box (`MoneyInput`, `client/components/form/Primitives.tsx`) dropped commas as they were typed.
- The shared reader (`read` in `client/lib/amount.ts`) dropped them too. It backs every `parseAmount` call,
  including the other-currency rate box (`OtherCurrenciesPanel.tsx`), which keeps the text as typed.

## The rule

A comma is a decimal mark unless it plainly groups thousands.

1. Text with a point in it: every comma groups thousands, as before ("1,234.50" is 1234.5).
2. No point, and the commas group thousands: the part before the first comma is 1 to 3 digits not starting
   with 0, and every part after a comma is exactly 3 digits. The commas are dropped ("1,000" is 1000,
   "1,234,567" is 1234567, "89,500" is 89500).
3. Otherwise the last comma is the decimal mark and any earlier comma is dropped ("12,50" is 12.5, "0,92" is
   0.92, "0,925" is 0.925, "1,5" is 1.5, "12," is 12, ",5" is 0.5, "1,2345" is 1.2345).

The one case this can't tell apart: a comma followed by exactly three digits after 1 to 3 leading digits, like
"1,500". It reads as 1500, as it always has. The box shows "1,500" when it's left, so a reader who meant 1.5 sees it.

## The change

- `client/lib/amount.ts`: one function, `withDecimalPoint`, applies the rule; the reader uses it.
- `MoneyInput`: keeps what is typed in the box while it has focus, and hands the screen the figure with a
  point (the screens' contract is unchanged: digits, one point, a leading minus where allowed). "1,0" on the way
  to "1,000" isn't turned into "1.0" for good, because the rule is applied to the whole text each time.
- The rate box needs no change of its own: it reads through `parseAmount`.
- Tests first: the reader, the amount box (typing and leaving), and the add-currency rate box.
- One What's new line, a draft for the owner's word.

Left alone: boxes of `type="number"` (Setup's income, the lira rate, APR), which the browser reads in the phone's
own format; the bank statement reader, which reads a printed column in the bank's format.

No data change, no schema change, no server change. Figures saved before this fix are not changed.
