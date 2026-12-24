# Stale roadmap lines

Owner, 24 Dec 2026: "Continue the improvement i will check at the end". Fix 12 of the ESSA deep dive Doc.

## What's wrong

`docs/ROADMAP.md` still calls merged work unfinished. Checked against GitHub on 24 Dec 2026:

- Phase 9-N sub-phases 1 to 6: PRs 63 to 69, merged 13 and 14 Dec. The roadmap says "draft branches, not merged".
- Day by day's calendar view: PR 106, merged 17 Dec. The phase table says "on a draft branch".
- Can I afford it?: PR 148, merged 22 Dec. Yearly costs set aside: PR 149, merged 22 Dec. Money you lent: PR 151,
  merged 22 Dec. The roadmap says "built on a branch" and "Not started".

## The change

Each of those lines says what merged and when, with the PR number. History in the rest of the file stays as it is,
and so does `docs/evidence`. Nothing in the app changes.

## Tests (first, failing)

`client/roadmap-truth.test.ts` reads the roadmap and holds these lines.

**Status:** 🟡 Built on `s129/roadmap-truth`, not merged.
