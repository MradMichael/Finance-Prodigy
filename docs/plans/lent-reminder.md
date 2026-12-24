# A reminder for money you lent

Owner, 24 Dec 2026: "Continue the improvement i will check at the end". Feature 6 of the ESSA deep dive Doc: "a
friendly WhatsApp reminder that you write and send yourself".

## The change

On Money you lent, an open loan gets a Remind button. It shows a message you can edit: "Hi Rami, just a friendly
reminder about the $200 I lent you on 01/12/2026. Whenever suits you is fine." (after part was paid back: "the $150
still to come of the $200"). Under it, Copy puts the words on the clipboard, and Open WhatsApp opens WhatsApp with the
words filled in and no number, so you pick the chat and press send yourself. ESSA sends nothing and stores nothing.
A draft for the owner's word.

## Tests (first, failing)

`lib/lentReminder.test.ts` (the words, the link) and a case in `components/screens/LentScreen.test.tsx`.

No data download needed.

**Status:** 🟡 Built on `s125/lent-reminder`, not merged.
