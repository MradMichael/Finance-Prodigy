# Privacy, Terms and the delete-account page match what ESSA does

Owner's yes to build: 27 December 2026 ("Yes, with Lebanon"). The wording is a draft for his word, and going live waits
for its own yes. No lawyer has reviewed the text; the notice that said so goes only because he approves dropping it.

## What a person sees

Before: both pages open with a "draft" box, the Terms have an empty spot for the governing law, the Privacy Policy
speaks only of a browser, gives no time for the server's records, and names one older copy of the database where there
are nine. The delete-account page points to an explanation the Privacy Policy no longer has.

After: no box, the laws of Lebanon, a section on the Android app, what the server writes down and for how long, all the
older copies, and a delete-account page that says the same.

## Where each fact comes from

| Sentence | Source |
| --- | --- |
| The app's data stays out of Android's backups and transfers | `AndroidManifest.xml`, `data_extraction_rules.xml` |
| Fingerprint unlock and reminders | `client/lib/deviceUnlock.ts`, `client/lib/phoneReminders.ts` |
| What the server writes down | `server/src/routes/sync.ts`, `server/src/lib/logger.ts`, `emailRef.ts` |
| Kept for 7 days | render.com/docs/logging, for our plan; on 27 December the oldest line in the log was from 20 December |
| Eight copies, 12 to 26 December | Neon: seven "pre-merge" branches and one snapshot |

## The owner's to decide

- The end date for the eight copies: "No date yet" (27 December 2026). The page says so, and changes when he sets one.
- The public email address on both pages.

## Before it goes live

- `client/lib/legalDates.ts` holds both "Last updated" days: set them to the day it merges.
- A copy made or deleted on Neon before then changes the paragraph on the copies.
- The nightly backup is off, so the page doesn't mention it. Switching it on needs a line here first.
- A change of Render plan or host changes the 7 days.
