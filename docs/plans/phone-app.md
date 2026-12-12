# ESSA as a store app (Capacitor): plan, decisions, status

**Written:** 2026-12-12, at the start of the build.
**Authority:** `docs/CLAUDE_CODE_BRIEF.md` (rules 1 to 19) and `docs/ROADMAP.md` (Phase 7) still govern. This file
records one feature's plan, the owner's decisions and each item's status; it replaces neither.
**Public repository:** live bugs are named here by label only (LB6), as in `app-readiness.md`.

## Owner's decisions (2026-12-12)

| # | Decision |
|---|---|
| E1 | **Route:** one Capacitor app with phone features, **Google Play first** (closed test), then the App Store. Owner, in answer to the publishing plan: "Google first, then Apple". This replaces `app-readiness.md`'s "Not planned: a native wrapper" and its Trusted Web Activity route (B0 to B3). |
| E2 | **Build now, as draft PRs:** items 1 to 9 below. Owner: "Start building". Nothing is merged, bought or submitted, and no store account is opened. |
| E3 | **LB6 stays a gate for the stores, not for the code.** The plan for its fix is written for the owner's yes before it's built. `app-readiness.md` D4 (LB3 and LB6 fixed before app-store work) still holds for anything submitted to a store. |

## Items and status

Each item is its own branch and pull request, each one a SAFE STOP. Rule 6: nothing here is complete until the
owner checks it on a phone.

| # | Item | Status |
|---|---|---|
| 1 | The client built as plain files for the app (`npm run build:app`), calling the server directly, its content policy in the page; the server accepts the app's origins (`APP_ORIGINS`) | Draft PR |
| 2 | Capacitor project for Android in the repo, built in the cloud (GitHub Actions); iPhone later | Draft PR |
| 3 | Fingerprint or face unlock in place of the password on every cold start | Draft PR |
| 4 | Reminders on the phone: payday, bills due, the export reminder | Draft PR |
| 5 | The encrypted data kept in the app's own storage too, so it survives the web view being cleared | Draft PR |
| 6 | "Download my data" through the phone's share sheet | Draft PR |
| 7 | An "update ESSA" screen when the app is older than the data | Draft PR |
| 8 | First-open note that the app is its own copy unless backup is on, with import from an export file | Draft PR |
| 9 | A web page to ask for account deletion without the app (Google requires one) | Draft PR |

## Item 1: how the app build differs from the website

- `NEXT_PUBLIC_ESSA_TARGET=app` (set by `scripts/build-app.mjs`) and `NEXT_PUBLIC_ESSA_API_BASE` (the server's bare
  https origin, required; the build refuses to start without it).
- Next's static export into `client/out`, one folder per page. The `/api` proxy route is left out (the app folder's
  only `.ts` route file), and so are the rewrite and the response headers, which an export can't serve.
- Every call to the server goes through `lib/appTarget.ts` `apiUrl()`: relative `/api` on the website, the server's
  own address in the app. Error reports go by fetch in the app, not by beacon.
- The content policy is the website's, as a `<meta>` tag (`lib/appShell.ts`, `securityHeaders.js` `appPolicy`),
  with the server added to `connect-src` and without what a meta tag can't carry (`frame-ancestors`, the report
  directives). Next puts its own script tags above the meta tag in the built head.
- No service worker in the app.
- Server: `APP_ORIGINS` (comma-separated, bare `https://` or `capacitor://` origins only) adds the app's origins to
  CORS. Unset, the server answers exactly as before.
- **Known difference:** the app's calls reach the server directly, not through the site's route, so the rate limits
  count each phone by its own address (the server sees it directly), and nothing is vouched for by `ESSA_PROXY_KEY`.

## Item 2: the Android project

- `client/android` is what `npx cap add android` (Capacitor 9.2) makes, committed; the copied pages
  (`app/src/main/assets/public`) and build output stay out of git. `client/capacitor.config.json`: app name ESSA,
  pages from `out` (the app build), served from `https://localhost` (the origin `APP_ORIGINS` lists), no live
  website, no plain-http content. Target API 37 (Google Play needs 36 or later for new apps), oldest Android 8 (API 26).
- **App id `com.mradmichael.essa`** is a proposal: the owner says yes or names another before anything goes to a
  store, because a published app id can't change.
- Android backup and phone-to-phone copies are off for the app's data (`allowBackup="false"`,
  `res/xml/data_extraction_rules.xml`), because the privacy page names no such copy. A new phone gets its data by
  signing in (sync) or importing an export.
- `.github/workflows/android.yml` builds a debug APK on every pull request that touches `client/`, and by hand.
  The server address comes from the repository variable `ESSA_API_BASE`, a placeholder until the owner sets it.
  No signing key and no store upload: a signed `.aab` for Play comes after he opens the Play account.
- The launcher icon and splash are Capacitor's defaults until ESSA's are made (on the improvements list).
- Commands need Node 24 (Capacitor's command line refuses older): `npm run build:app`, `npx cap sync android`.

## Item 3: fingerprint or face unlock

- App build only; the website keeps D1 (the password at every cold start).
- After a password sign-in the app offers it once per account ("Not now" is remembered). Profile has a switch.
  On the next start the sign-in page asks the phone at once; a cancel leaves the password form.
- What's kept: the session's data key and backup token, saved by Android Keystore behind a key that needs a fresh
  fingerprint or face check for every read (`BIOMETRY_CURRENT_SET`, no grace period), through
  `@capgo/capacitor-native-biometric` 9 (MPL-2.0). A fingerprint added later invalidates it; the app then says so
  and asks for the password. Page storage keeps only whose it is, never the key.
- Switched off by: Sign out, Delete account, and every password change on this device (the saved backup token comes
  from the password). Not by the forced sign-out of a session without its key, which is every cold start.
- Wording for the owner to approve (`lib/deviceUnlock.ts` `DEVICE_UNLOCK`, `components/DeviceUnlockSetting.tsx`):
  "Unlock with your fingerprint next time?", "ESSA will open with your fingerprint or face instead of your password.
  Signing out switches it off.", "Turn on", "Not now", "Unlock with fingerprint or face", "Use password",
  "Fingerprint unlock was switched off because this phone's fingerprints or face changed. Sign in with your password
  to turn it on again.", Profile's "Fingerprint unlock" / "Open ESSA with your fingerprint or face instead of your
  password." / On, Off, Turn on, Turn off.
- UNVERIFIED until checked on a phone: the prompt itself, and the Keystore invalidation on a new fingerprint.

## Item 4: reminders on the phone

- The phone schedules them itself (`@capacitor/local-notifications` 9); nothing goes through a server, and they
  fire with ESSA closed. Off until the person turns them on in Profile ("Reminders on this phone"), which asks
  Android's permission to show notifications.
- Three kinds, each at 9 AM local time (`lib/phoneReminders.ts`): a bill on its next due day; payday, the next
  period's first day, only when a payday is set; the export reminder (D3) with backup off, 14 days after the later
  of the last download and its clock. None for a bill already overdue (Home's banner asks about those).
- Names, never amounts, since notifications show on the lock screen. The next 35 days, rebuilt by Home a moment
  after the data changes (`components/usePhoneReminders.ts`), so the following cycle's reminder is set the next
  time ESSA is opened.
- Removed by Sign out, Delete account and the switch turned off; not by the forced sign-out at a cold start.
- The plugin's exact-alarm permission is removed (`tools:node="remove"`): Play keeps it for alarm and calendar apps,
  and a 9 AM reminder can be a few minutes late.
- Wording for the owner to approve: "{name} is due today" / "Open ESSA to mark it paid."; "Payday" / "A new period
  starts in ESSA today."; "Download a copy of your ESSA data" / "Backup is off, so this phone holds the only copy.
  Profile has Download my data."; Profile's "Reminders on this phone", its line "Bills on the day they're due,
  payday, and a reminder to download your data when backup is off. They show names, never amounts.", and "The
  phone didn't allow notifications. You can allow them for ESSA in the phone's settings, then turn this on."
- Based on main's payday logic; PRs 61 and 62 (early salary, payday change) don't change the payday date used here.
- UNVERIFIED until checked on a phone: delivery while the phone sleeps, and after a restart of the phone.

## Item 5: the data kept in the app's own storage

- In the app build every write of an ESSA key (`essa_...`) to the page's storage (localStorage) is also made to the
  app's own storage (`@capacitor/preferences` 9: Android's private app files, which `data_extraction_rules.xml`
  already keeps out of cloud backup and device transfer), one at a time in the order made (`lib/appStorage.ts`).
- On every start, before any screen reads the page's storage, `components/AppStorageGate.tsx` puts back each key
  the web view lost. Where both hold a key, the page's copy wins and is copied over; the first start after this
  update copies everything the page holds.
- Copied as it is: records stay encrypted. Session storage, where the unlocked key and sync token live (D1), is
  never copied, so a cleared web view still asks for the password or the fingerprint. The quota probe isn't kept.
- Removals and Clear go through too. Delete account resolves only once the app's storage has dropped the account,
  so closing the app straight after can't leave a copy for the next start to bring back.
- If the app's storage fails, the page's storage carries on as before and the app still opens.
- Known gap: a removal that hasn't reached the app's storage when Android kills the app (a fraction of a second)
  comes back on the next start. Sign out is the case that matters; it then opens to the password, as a cold start
  does, since the unlocked key is never kept.
- UNVERIFIED until checked on a phone: Android clearing the web view's storage on its own; the test here clears it
  in a simulated web view (`lib/appStorage.test.ts`).

## Item 6: the share sheet

- The app's web view has no downloads, and Android's web view can't share files from the page. So in the app,
  "Download my data" (Profile and the Overview's reminder) and the monthly report's Share write the file to the app
  cache's `exports` folder (`@capacitor/filesystem` 9) and open the phone's share sheet for it (`@capacitor/share`
  9), where the person picks Save to Files, Drive, mail and so on (`lib/phoneShare.ts`). Same file and file name as
  the website's download.
- The folder is emptied before each new file, and by Delete account, so at most one copy sits there. The cache isn't
  backed up, and Android may clear it on its own.
- `file_paths.xml` lets other apps open only that folder. Capacitor's template opened all shared storage and the
  whole cache; ESSA has no camera input, the one other user of it.
- The export reminder's time (D3) is recorded only once the file was shared, not when the sheet was closed.
  Profile keeps "Preparing…" until the sheet closes and says "The phone couldn't open the share sheet. Try again."
  when it failed (wording for the owner to approve).
- The website is unchanged.
- UNVERIFIED until checked on a phone: the sheet's targets, and whether Android reports a share to some apps as
  closed.

## Item 7: the "Update ESSA" screen

- ESSA already stops syncing when the backup was saved by a newer version (the schema floor) or the server refuses
  this build (the build floor, TODO 154), and says "Reload ESSA to update it". A reload updates the website, not a
  store app.
- In the app build, the same stops open a screen, "Update ESSA", with the store's sentence and an "Open Google Play"
  link to the app's page (`components/AppUpdateScreen.tsx`); "Not now" closes it for this visit and Home's notice
  stays. Home's notice and Profile's results use the same sentences (`lib/appUpdate.ts`). Nothing else changes:
  edits stay on the phone until the update.
- Wording for the owner to approve: "Your backup was saved by a newer version of ESSA, so this phone has stopped
  syncing. Update ESSA from Google Play. Until then, changes stay on this phone." and "This version of ESSA is out
  of date, so this phone has stopped syncing. Update ESSA from Google Play. Until then, changes stay on this
  phone."
- The link finds nothing until ESSA is on Google Play. The iPhone build will need the App Store's wording and link.
- Not covered: with backup off nothing syncs, so a copy from a newer version imported from a file isn't caught here.
- The website is unchanged.

## Item 8: the first-open note, and import from a file

- The app keeps its own copy of the data, apart from ESSA in a browser; with backup off nothing passes between them.
  The first time an account opens in the app, the Overview shows "This app keeps its own copy"
  (`components/AppFirstOpenNote.tsx`), worded by the backup choice (undecided counts as off, as `syncAllowed` does):
  - off: "ESSA on this phone keeps its own copy of your data, apart from ESSA in your browser. To bring data over,
    use Download my data in the browser, then Import from file on Profile here. Turning on backup keeps a copy on
    ESSA's server."
  - on: "ESSA on this phone keeps its own copy of your data. Backup is on, so your changes are copied to ESSA's
    server and you can restore them on another device."
  - "Open Profile" and "Got it" both dismiss it for that account on this phone (`essa_app_intro_seen_<id>`, kept in
    the app's own storage by item 5, removed by Delete account). Wording for the owner to approve.
- Import from a file is Profile's existing "Import from file" (`restoreFromExport`), unchanged. In the app the
  file input opens Android's file picker through Capacitor's web view. UNVERIFIED on a phone: whether the picker
  offers a .json file saved from the share sheet to Files or Drive (the input accepts `application/json,.json`).
- The website is unchanged.

## Item 9: the account deletion page

- Google Play asks for a web address where someone can ask to delete their account and data without the app. That
  is `/delete-account` on the website (`app/delete-account/page.tsx`, wording in `lib/deleteAccountText.ts`): in
  ESSA (Profile, Danger zone, Delete account), on the website by signing in when backup was on, or by email to the
  Privacy Policy's contact when neither works; then what deleting removes and what stays. It needs no sign-in.
- Consistent with the Privacy Policy's "Deleting your data", and it points there for the older copies (LB6) that only
  a hand deletion removes. Wording for the owner to approve, including the promise to reply when a hand deletion is
  done.
- For the owner: Google's form also asks whether any data is kept after deletion and for how long. The database
  host's own restore history may hold a deleted copy for its retention window; that answer is the owner's to give.
- Nothing links to the page yet; the Play listing will. A link from the Privacy Policy is on the improvements list.

## §6.5 readiness

1. **What reverses it.** Each item is a revert of its merge. The website build is unchanged by item 1 (the website's
   tests run as before); `APP_ORIGINS` unset returns the server to its old answers.
2. **Inherited claims.** Store rules and fees come from the publishing plan (12 Dec 2026) and are re-checked before
   anything is submitted. Android web view behaviour (storage clearing, keepalive uploads across origins) is
   UNVERIFIED until checked on a phone.
3. **Units.** No money math in items 1, 2, 6, 7 and 9.
