# An Android test app that keeps up with main

Owner, 25 Dec 2026: "Can you create an app that I can test now on my phone and be synced to git and the database?", then
"Plan the Android file", then "Build both" (the two pull requests below).

**Authority:** `docs/CLAUDE_CODE_BRIEF.md` and `docs/ROADMAP.md` still govern. `phone-app.md` holds the app itself,
`play-release.md` the signed build for Google Play. Neither changes here.

## Before

The Android workflow makes a debug file on each pull request, in a zip behind a GitHub sign-in. The project sets no debug
key, so each run makes its own, and Android won't install a file over one signed with another key: updating means
uninstalling, which wipes the app's own copy of the data.

## Pull request 1: a file after each merge

- **"ESSA Test" is its own app** (build type `phoneTest`, id `com.mradmichael.essa.test`), beside ESSA from Google Play
  later. It starts from the release build, so it's shrunk as the store's is and can't be opened with a debugger: it
  holds real data.
- **It installs over the last one and keeps its data**, because every file carries the same key and a higher number (the
  workflow's run number).
- **`android-test.yml`** runs after a merge that touches `client/`, or by hand, on main only. It refuses to build without
  the live server's address (`ESSA_API_BASE`), checks that address is in the built pages, builds, signs, checks the
  signature, and puts the `.apk` on the Releases page as a pre-release. The newest five stay.
- **Until the key is added it says so and stops**, without failing the merge.
- **The pull request build makes the same app** with a key made there and thrown away.

### Why a key of its own, not the Play upload key

Google signs what Play installs with a key it keeps, so sharing the upload key wouldn't let one update the other. The
upload key is used by hand, a few times a year; this one is used at every merge. Someone who got the test key could make a
file that installs over ESSA Test, but only if the owner installed it.

## Pull request 2: the app says when a newer file is ready

- ESSA Test asks GitHub's public list of releases when it opens and when it comes back into view, and shows a line with a
  link to the file when there's a newer one.
- The "Update ESSA" screen, shown when syncing stops because the app is too old, opens Google Play today, where ESSA isn't
  published yet. In ESSA Test it opens the Releases page.
- Only the test build may call GitHub; the store build's content policy is unchanged.

## The owner's steps, once

1. Make the test key on the laptop, outside the repository's folder (PowerShell; needs Java's `keytool`). It asks for a
   password twice. Keep the file and the password somewhere safe:
   `keytool -genkeypair -storetype PKCS12 -keystore essa-test.jks -alias essa-test -dname "CN=ESSA Test" -keyalg RSA -keysize 2048 -validity 10000`
2. Copy the file as text, in the same folder:
   `[Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\essa-test.jks")) | Set-Clipboard`
3. GitHub, the repository, Settings, Secrets and variables, Actions. On the Secrets tab add `ESSA_TEST_KEYSTORE_BASE64`
   (the copied text) and `ESSA_TEST_KEY_PASSWORD`. On the Variables tab check `ESSA_API_BASE` is the live server.
4. Actions, Android test app, Run workflow, on main.
5. On the phone: in ESSA in the browser, check Profile's "Last synced" first. Then open the Releases page, tap the `.apk`,
   allow the install, and sign in. The app starts from the server's copy.

## What can go wrong

- **A lost key.** A new one can't update the installed app: uninstall, install and sign in again. Anything not synced is
  gone, so keep backup on.
- **The app is older than the website.** When a merge changes the shape of the data, the app stops syncing until it's
  updated and says so. Changes stay on the phone meanwhile.
- **The files are public**, as the code is. They hold the server's address, no key and no data.
- **Android's developer verification.** Google starts it worldwide in January 2027, over several months, for every way of
  installing an app. Its limited distribution account is free, asks for no ID and allows 50 devices; or a one-time phone
  setting, with a one-day wait, allows unregistered apps (Google's Android developers blog, read 25 Dec 2026).

## Status

| Item | Status |
|---|---|
| 1. A file after each merge | Pull request 183 |
| 2. The app says when a newer file is ready | Pull request 184 |
| Installed on the owner's phone, then updated in place | Waits on the key |

## §6.5 readiness

1. **What reverses it.** Reverting the merge. Files already on the Releases page stay until deleted there.
2. **Inherited claims.** That a second file installs over the first and keeps the data is Android's documented rule, and
   UNVERIFIED on a phone. So is whether the shrunk build keeps every plugin working (fingerprint, reminders, share).
3. **Units.** No money math.
