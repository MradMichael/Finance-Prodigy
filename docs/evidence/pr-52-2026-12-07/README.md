# PR #52: a minimum version for uploads (TODO 154, 2026-12-07)

Each run has the server's own output beside it (`*-server-*.log`). Its refusal lines hold only `ts`, `level`, `event`, `storedVersion`, `pushedVersion` and `build`. The test runner's banner printed the machine's local path, which names its user; those paths are redacted to `<local>`, and the logs are saved as UTF-8.

**A, the schema floor.** An old installed app (`a954d5c`, v11, port 3108, with its service worker) and this PR (v12, 3107).
- **run4, the result:**
  1. The old app's upload, its fetch held back, was refused (409 client_outdated). The server's copy stayed v12, without the edit, read after the new device fetched it.
  2. The old app retried at 1 minute (2 uploads in 75 s, both refused) and never met the rate limiter (no 429).
  3. Its fetch allowed, it stopped by its own check and said S1.
  4. After the deploy it offered Reload; its edit was kept and uploaded, so the server holds all three assets. Nothing lost.
  - The old app's Home shows its usual "aren't backed up yet… will try again" while refused. It doesn't show the server's sentence there.
- **run3:** the same, but its "nothing lost" was read from the new device's own copy before it fetched, so it was wrong. Fixed in run4.
- **run1 and run2:** faults in the test script, not the app.
  - run1: a section was left open, so step 3 couldn't add the edit.
  - run2: started before the script was fixed, and stopped.

**B, the build floor.** This PR alone, the server's `MIN_CLIENT_BUILT_AT` a day ahead.
- **run3, the result**, at 390 and 1280: every upload was refused (reason "build"); the app stopped and said S2; axe found nothing in six themes with the notice showing; no 429.
- **run1:** the script reloaded the page before looking. The stop lives in the page, so a reload clears it until the next refused upload, and the notice read "(none)". Fixed in run3.
