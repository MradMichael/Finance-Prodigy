# Balance Check closes the cycle that just ended (2.4.143, Fix A)

Found in the live test, 18 Dec 2026, and planned by the laptop's fix plans the same day (Fix A of 2.4.143). Owner's
word, same day: "Go with your picks" (which includes: don't repair closes already stored; a later check-in fixes them).

## What was wrong

"Close this cycle" closed the cycle you're in. The close pins every account's baseline to that cycle's last moment,
which hasn't come yet, so every entry logged after the close but before the cycle ends counts as "before the
baseline" and drops out of Expected. Live, with December closed on 18 Dec, $5 of cash logged that day left Expected
at $250; after Reopen it read $245.

Fix B (2.4.144, merged) made reopen keep a balance checked in since. This is the other half.

## The change

- `closableCycleKey(data, now)` in `localData.ts`: the most recent cycle that has ended, under today's payday (the
  period before the current one, the way the unclosed list already counts, so a payday change that stretches the
  current period is followed). Null when nothing you track is dated on or before that cycle's last day, so a new
  account isn't offered a cycle from before it existed (the unclosed list's own activity rule).
- `planClose(data, cycleKey, entries, adjustments, now)` in `localData.ts`: the close step, moved out of the screen so
  it can be tested directly. It refuses a cycle that hasn't ended and one that is already closed, and otherwise
  returns the one write (balances, correction rows, the record), unchanged from the screen's own code.
- `canReopen`: a close can be reopened while its cycle is still the most recent one that has ended, that is until
  the next payday passes (it used to be "while the cycle is current").
- `unclosedCycles` starts one cycle earlier, so the button's cycle isn't listed twice.
- Balance Check: the button names the cycle's dates ("Close 27 Oct – 26 Nov") and closes that cycle. Once it's
  closed the line shows "Closed on …" and Reopen, and the button comes back after the next payday. Every close is
  now a late close, so Expected is taken as of the cycle's end, which is the path past cycles already use.
- The close dialog says until when it can be reopened, by date.
- Tests first: `lib/period-close.fix-a.test.ts` and `components/screens/BalanceCheckScreen.fix-a.test.tsx`. Tests
  that pinned their clock inside the cycle they close or reopen move the clock to the next cycle; none is deleted.
- One What's new line, a draft for the owner's word.

No schema change, no data change.

## Not in this change

- Closes already stored that were made before their cycle ended stay as they are (owner's pick). Entries logged
  between such a close and that cycle's end stay outside Expected until the next check-in of that balance.
- A close of the cycle you're in that is still in force keeps showing nothing on the screen until its cycle ends;
  then it's the button's cycle, shows "Closed on …", and can be reopened until the next payday.
