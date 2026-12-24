# The last copies of the old cent rounding

Owner, 24 Dec 2026: "Continue the improvement i will check at the end". Fix 9 of the ESSA deep dive Doc.

## What's wrong

`roundMoney` (lib/localData.ts) is the app's cent rounding: it rounds a half cent such as 1.005 up. Six money figures
still use `Math.round(x * 100) / 100`, which rounds it down (1.005 * 100 is 100.49999999999999). The difference is one
cent, now and then, and two screens can disagree by it.

## The change

Each of these calls `roundMoney`: a tracked balance's dollar figure and the expected balance in
`lib/computeDashboard.ts`, `lib/foreignCash.ts`, `lib/trips.ts`, `lib/logAgain.ts` and `components/CloseCycleModal.tsx`.
Left as they are: `paceRatio` (a ratio, not money) and the travel map's coordinates (`PlacePicker.tsx`).

## Tests (first, failing)

`lib/rounding-copies.test.ts`: Log again, a foreign cash entry and a trip's budgets round 1.005 to 1.01; none of the
five files keeps the old copy for money.

A stored amount can come out one cent different only when it's typed with a half cent, which the amount box doesn't
allow; nothing already stored is changed, and no data download is needed.

**Status:** 🟡 Built on `s118/rounding-copies`, not merged.
