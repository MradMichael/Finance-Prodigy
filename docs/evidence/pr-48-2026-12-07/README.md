# PR #48: notice wording and the clearing at every open (2026-12-07)

- **Runs 3 (390 wide) and 4 (1280 wide):** the results.
- **Runs 1 and 2:** kept as evidence of two faults in the test script, not the app:
  - run 1 ran both widths on one test server, and the server's rate limit held back the 1280 pass;
  - in runs 1 and 2, the script picked the first Edit button on each device, which on one device wasn't the same entry, so the axe rounds made no clash.
