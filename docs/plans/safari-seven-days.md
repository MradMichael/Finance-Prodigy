# Safari deletes a site's data after 7 days: say so in time

Found by the audit of 25 Dec 2026 (1.4). Owner, 26 Dec 2026: "Start the two fixes".

## What was wrong

With backup off, the only copy of a person's data is in their browser. Safari deletes everything a website saved after
7 days without a visit. ESSA's reminder to download a copy came after 14 days, and nothing in the app mentioned Safari.

## The rule, from WebKit

Read on 26 Dec 2026 (webkit.org/tracking-prevention, webkit.org/blog/10218, and Apple's WWDC 2020 session 10188):

- It covers local storage, IndexedDB and service workers: all that ESSA saves.
- It counts 7 days of using the browser with no tap, click or key press on the site. Opening ESSA and scrolling isn't enough.
- It's on by default in every app that shows pages with WebKit since iOS 14 and macOS Big Sur, so Chrome, Firefox and Edge on
  an iPhone or iPad are covered as Safari is. Chrome, Edge and Firefox on a Mac use their own engines and aren't.
- A site added to the Home Screen is exempt, and its data is kept apart from Safari's.

A warning can only be read by someone who opens ESSA, and the person at risk is the one about to stay away. So it can't wait
for the week to be nearly over: it has to come at the first visit with something to lose.

## The change (client only)

- **Home.** In a browser the rule covers, with backup off and something in the account: "Safari can delete your ESSA data if
  you don't use ESSA for 7 days. Backup is off, so this is the only copy. Download one now, or turn on backup in Profile."
  With "Download my data", "Open Profile" and "Not now". It shows at once, then again 7 days after a download or a "Not now".
  It takes the 14-day reminder's place there. Other browsers keep that reminder as it was.
- **Profile, "Storage on this device".** The same rule, and that ESSA on the Home Screen isn't covered but starts empty there.
- On an iPhone or iPad, the other browsers read "This browser" where Safari reads "Safari".

Backup is named as one of two choices, since the rule since 30 Sep 2026 is that nothing urges an upload on someone who
turned it off.

## Tests first

`lib/weekRule.test.ts` (which browsers), `components/FinancialDashboard.week-rule.test.tsx` (when it shows) and a case in
`components/StorageKeep.test.tsx`.

## Not known

- Not tried on an iPhone, an iPad or a Mac.
- WebKit's page speaks of the Home Screen, not of a Mac's Dock. ESSA opened from the Dock is treated as exempt too.
- Whether "Ask this browser to keep it" stops the 7-day deletion: WebKit doesn't say, so the warning shows either way.
- Someone who turned the rule off in Safari's settings still sees the warning; a page can't tell.
