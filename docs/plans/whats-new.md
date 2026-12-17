# Tell people what changed in each new version

Owner's ask (17 Dec 2026): "whenever a new version is out you should tell the user what was updated".

## What already happens

When a new build is out, ESSA shows "A new version of ESSA is ready. Reload to use it." (UpdateNotice, owner-approved)
and Profile shows the version line with Check for updates (VersionCheck). Nothing says what changed.

## What changes

After the reload, the first time the new version opens, a short **What's new** card shows once, with a few plain
lines on what changed for the person using it. "Got it" closes it and it doesn't come back for that version.

Example, for the payday work:

> What's new
> - You can start the cycle you're in on a new payday, from Setup.
> - "I got paid today" in Setup starts this month's cycle on the day your salary comes.
>
> Got it

## Rule

- The notes live in one file in the code, `client/lib/whatsNew.ts`: a list of releases, newest first, each with a date
  id and one to five lines. Each PR that changes what a person sees adds its line there in the same PR, drafted for
  the owner's word like any other wording. A PR with nothing a person would notice adds none.
- A release with no new lines shows nothing, so a fix-only build doesn't interrupt anyone.
- The device remembers the newest note it showed (one key in the browser's storage, kept beside the data, not inside
  it). Everything newer than that shows together, newest first, up to the last three releases.
- A new account sees nothing: it starts with the newest note as already seen. An account that already has entries and
  no key yet (everyone, the first time this ships) sees the newest release's lines once.
- The card waits while the "Reload" notice or the update screen is up, so two notices never show at once.
- The same works on the website and in the Android app, which carries the same pages.

## Storage

Nothing in the saved data or the backup changes: the "last shown" key sits beside the data on the device, like the
theme. No schema bump, no server change.

## Tests (first, failing)

- The notes file: ids unique, newest first, one to five lines each, each line short enough for a phone.
- Shows once: with notes newer than the key, the card lists them; Got it stores the newest id and it doesn't show
  again; a newer release later shows only its own lines.
- New account: nothing shown, key set. Existing account with no key: the newest release shows once.
- A release with no lines shows nothing. More than three unseen releases: only the last three.
- Not at the same time as the Reload notice.

## Wording for the owner's word (drafts)

- Title: "What's new". Button: "Got it".
- First notes: lines for the payday changes now live (PRs 102, 103, 108) and, once merged, PR 111.

## Size

About 7 files: lib/whatsNew.ts (notes and the "what to show" check), components/WhatsNew.tsx, app/page.tsx (mount it
on Home once the account's data is loaded, since the new-account check needs the data; the layout has none),
UpdateNotice.tsx (says when its Reload notice is up), three test files. One PR, nothing merged without the owner's yes.

## Not in this PR (for the improvements list)

- A "What's new" list in Profile to read past notes again.
- Notes for the Google Play listing, which the store asks for separately when the app is published.
