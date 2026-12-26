# The first open after an update

Found by the browser audit of 26 Dec 2026 (its problem 5). Owner, 26 Dec 2026: "Fix all five".

## What the audit saw

On a phone-sized browser, the first open after an update showed one script error, and Statistics, Projections, Can I afford
it?, Trips and Currency "wouldn't open". Opening ESSA again fixed it.

## What was wrong

The audit's own log shows two separate things.

**1. The screens were never asked to open.** All five sit in the two lower full rows of the phone's More menu; the three that
opened (Debts, Budget, Goals) sit in the upper rows. The test waited for a button it couldn't press. After an update, a card
floats over the bottom of the screen (What's new, or "A new version of ESSA is ready"), exactly where the menu opens, and it was
above the menu. So the lower rows were covered until the card was closed. The merge notice and the "Logged" line cover the menu
the same way, with no update involved.

**2. The script error came during sign-in.** When the page moves to another page (sign-in to Home, Home to Profile, or a link
scrolled into view), Next fetches that page's data from the server. After an update the server answers with the new build's
data. Next compares the build only after reading it, and reading it already loads the new build's code into the old page.
Code from two builds in one page can fail with exactly the error in the log.

## The change (client only), one pull request each

1. The More menu opens above the cards. The card is still there once a screen is picked or the menu is closed.
2. The service worker reads the page data first. When it's from another build, the page gets an answer Next treats as "open
   that page in full", which is what Next did anyway, a moment too late. The page then opens from this build's own files.

## Tests first

`components/shell/more-over-cards.test.tsx`; `sw/sw-template.test.ts` for the worker.

## Not covered

- The worker's part reaches a person with the update after the one that carries it: until then the old worker answers.
- Two tabs open, Reload pressed in one: the other keeps its old page under the new worker until it's reloaded.
- The layout was reasoned from the classes and the audit's log. No phone was used.

No server change and no data change.
