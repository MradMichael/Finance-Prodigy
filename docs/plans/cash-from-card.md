# Took cash out of a card, in one tap

Owner, 24 Dec 2026: "Continue the improvement i will check at the end". The net worth thread's "took cash from NEO"
idea: an ATM withdrawal moves money from the bank to Cash, and today it takes picking From, card, To and Cash.

## The change

Above the Transfer form (My Finances), one button per saved card: "Cash out from Visa •••• 1234". It sets From to that
card and To to Cash; you type the amount and tap Transfer. The entry is the ordinary transfer's two legs, so it isn't
spending and both balances move in Balance Check. Nothing new is stored. A draft for the owner's word.

## Tests (first, failing)

`components/inputpanel/TransferSection.cash-out.test.tsx`: the button sets the form and the transfer's two legs; no
saved card, no button.

No data download needed.

**Status:** 🟡 Built on `s123/cash-from-card`, not merged.
