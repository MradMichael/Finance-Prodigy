# CI gaps

Owner, 24 Dec 2026: "Continue the improvement i will check at the end". Fix 11 of the ESSA deep dive Doc.

## What's wrong

- CI runs only on pull requests into main, so a pull request stacked on another branch gets no checks until someone
  runs them by hand.
- There's no coverage report and no dependency audit.
- Local runs use Node 22 while CI uses 24, so a local pass can differ from CI's.

## The change (`.github/workflows/ci.yml`, `.nvmrc`)

- `pull_request` without a branch filter: a pull request into any branch is checked. Pushes still check main only.
- The UTC leg runs `npm run test:coverage` in place of `npm test` (the same tests, with the existing v8 coverage over
  `lib/`), and uploads the report as the `client-coverage` artifact. No threshold: it reports, it doesn't block.
- A dependency audit in the client and server jobs, `npm audit --omit=dev --audit-level=high`, with
  `continue-on-error`, so a finding shows as a warning on the run without turning CI red. Making it block is a later
  decision for the owner, once the current findings are known.
- `.nvmrc` at the root says 24, so `nvm use` gives CI's Node.

## Tests (first, failing)

`client/ci-workflow.test.ts` reads the workflow and `.nvmrc`.

Nothing in the app changes; no data download needed.

**Status:** 🟡 Built on `s128/ci-gaps`, not merged.
