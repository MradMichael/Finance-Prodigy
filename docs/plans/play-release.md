# Signed Google Play release build: plan, decisions, status

**Written:** 2026-12-18.
**Authority:** `docs/CLAUDE_CODE_BRIEF.md` and `docs/ROADMAP.md` still govern; `phone-app.md` holds the app's other items.
This file records one feature's plan and status.

## Owner's decisions (2026-12-18)

| # | Decision |
|---|---|
| R1 | Build the signed release setup as planned ("Build it"). First version for Google Play: **1.0.0**. |

## What it does

- **One version number.** `client/package.json` `version` (three numbers, `x.y.z`) is the app's version.
  `versionName` is that text; `versionCode`, which Google Play compares, is `major * 10000 + minor * 100 + patch`
  (each part after the first 0 to 99), so every later version gets a higher code. 1.0.0 is code 10000.
  The rule is in `client/scripts/android-version.mjs` (tested) and `client/android/app/build.gradle` (the same rule);
  the Android pull request workflow checks the built app carries the code and name the script gives.
  A release is a pull request that raises the version (and adds its What's new line when users see a change).
- **Signing.** The release build signs with the owner's upload key only when the build's environment gives it:
  `ESSA_UPLOAD_KEYSTORE` (a path), `ESSA_UPLOAD_STORE_PASSWORD`, `ESSA_UPLOAD_KEY_ALIAS`, `ESSA_UPLOAD_KEY_PASSWORD`.
  Without them it's unsigned. `.jks` and `.keystore` files are ignored by git.
- **Release workflow** (`.github/workflows/android-release.yml`): started by hand, from main only. It stops if the
  `ESSA_API_BASE` variable or any of the four secrets below is missing, writes the key to the runner's temporary
  folder, builds `bundleRelease`, checks the bundle is signed (`jarsigner -verify`), always removes the key, and keeps
  `essa-<version>-<code>.aab` as a download for 7 days. The repository is public, so anyone signed in to GitHub can
  download that file while it's kept; it holds no secret (the key stays in the secrets).
- **Pull request check** (`.github/workflows/android.yml`): also builds the release bundle, unsigned, so a problem
  with the release build's code shrinking (R8, `minifyEnabled true`) shows before a release, and checks the version.

Google Play App Signing: Play keeps the key that signs what users install; the owner's key only proves uploads come
from him. A lost upload key can be replaced through Play Console support, a lost app signing key can't, which is why
Play keeps that one.

## The owner's steps (after this is merged)

1. Make the upload key on the laptop (needs Java 17 or later for `keytool`), and keep the file and passwords somewhere
   safe outside the repository:
   `keytool -genkeypair -v -storetype PKCS12 -keystore essa-upload.jks -alias essa-upload -keyalg RSA -keysize 2048 -validity 10000`
2. Copy the file as base64 (PowerShell, in the key's folder):
   `[Convert]::ToBase64String([IO.File]::ReadAllBytes("essa-upload.jks")) | Set-Clipboard`
3. GitHub, the repository, Settings, Secrets and variables, Actions, New repository secret, four times:
   `ESSA_UPLOAD_KEYSTORE_BASE64` (the copied text), `ESSA_UPLOAD_STORE_PASSWORD`, `ESSA_UPLOAD_KEY_ALIAS`
   (`essa-upload`), `ESSA_UPLOAD_KEY_PASSWORD` (the same password as the store's for a PKCS12 file).
4. Actions, Android release, Run workflow, on main. Download `essa-release-1.0.0` from the run's page.
5. Google Play Console (one-time registration fee, his account): create the app, let Play manage app signing, and
   upload the `.aab` to a testing track.

## Status

| Item | Status |
|---|---|
| Version from package.json, signing from the environment, release workflow, pull request check | Pull request |
| A signed bundle built by the workflow | Waits on the owner's key and secrets |
| Uploaded to Google Play | Waits on the owner's Play Console account |

## §6.5 readiness

1. **What reverses it.** A revert of the merge. Nothing the website or server runs changes.
2. **Inherited claims.** Play's rules (versionCode must rise with each upload, App Signing, target API) are checked
   again before the first upload. Whether R8 shrinking keeps every Capacitor plugin working is UNVERIFIED until a
   release build is checked on a phone.
3. **Units.** No money math.
