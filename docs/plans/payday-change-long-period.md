# ESSA: payday change when the new day has already passed (TODO 171, A, PR 2 follow-up)

**Status:** plan only, waiting for the owner's approval. Nothing is built.
**Written:** 2026-12-14, after the owner's choice that day: "Match the plan".
**Companions:** `client/lib/period.ts` (the payday log), `client/lib/localData.ts` (`changePaydayPatch`, `firstPeriodUnder`).

---

## 1. What changes

Moving the payday to a day that has **already passed this month** works differently today and in the approved plan:

| Change made on 12 Dec, payday 27th to the 1st | Periods |
|---|---|
| **Live now (PR 62)** | 27 Nov to 26 Dec, then a short period 27 Dec to 31 Dec, then 1 Jan onward |
| **Approved plan** | one period 27 Nov to 31 Dec, then 1 Jan onward |

The plan's rule: the current period "ends the day before the new payday's first date after today".

When the new day is **still ahead** this month (for example the 27th to the 26th on 15 Dec, or the 27th to the 15th on 1 Dec), both rules give the same dates, and nothing changes.

## 2. Why it isn't a one-line change

Each budget period is keyed by a calendar month: the period keyed `2026-11` starts on the 27th of November and ends where the period keyed `2026-12` starts. A period can't run past the next month's start, so the plan's 27 Nov to 31 Dec has no key to live in today.

The plan's period is 35 to 46 days long, depending on the day chosen. The live rule keeps every period inside one month's key, which is why PR 62 added the short period.

## 3. Proposed design

1. **A "no period this month" entry in the payday log:** `{ fromKey: "2026-12", day: 0 }`. A month whose day in force is 0 starts no period. Its days belong to the period before it, which ends where the next real period starts.
2. **`changePaydayPatch`:** when the new day has already passed this month, it adds the day-0 entry for each skipped month, then the new day's entry from the first period that starts after today. When the new day is still ahead, nothing changes.
3. **`period.ts`:** `cycleKeyForDate`, `cycleBounds` and `isCalendarMonth` skip day-0 months. A new `periodBefore(key, payday)` steps back over them.
4. **Every place that steps back through periods** uses `periodBefore` in place of `cycleKeyMinus`. There are 21 such places in 10 files: Statistics, Day by day, Transactions, Setup, the monthly report, "Your usual month", bill hints, the dashboard and the closes. Without this, a skipped month would show as an empty period.
5. **Changing back, and a second change while one is waiting:** they replace or remove the day-0 entries along with the waiting change, as they do now.
6. **Storage:** day 0 is a new value in a stored setting, so the schema goes from 16 to 17. Old data needs no change. A device still on schema 16 would read day 0 wrongly, so its sync must refuse the newer record, as it does for every schema bump. Because the schema changes, a Neon snapshot and "Download my data" come before merge.

## 4. Tests (written first, red before the code)

- The 12 Dec example gives one period, 27 Nov to 31 Dec, then 1 Jan onward.
- The longest case gives the right dates: moving the 27th to the 12th on 12 Dec gives 27 Nov to 11 Jan.
- The 15 Dec case (27th to 26th) and the 1 Dec case (27th to 15th) give the same dates as today.
- Changing back the same day restores the original periods exactly.
- Statistics, Day by day, the monthly report, "Your usual month" and the closes never list the skipped month.
- An early salary in the long period counts once, on the right day.
- The full suite passes in the three time zones (Beirut, UTC, Los Angeles).
- A schema-16 device refuses a schema-17 record.

## 5. Wording, for the owner's word (not built unless approved)

- **Setup**, before the change: the plan's "A new payday applies from your next period. Past periods keep their dates." in place of today's confirm text. For this case only, the plan's sentence isn't quite true, since the current period gets longer.
- **Home note**, on the long period itself: the plan's "This period runs {start} to {end} ({n} days) because your payday changed to the {day}." in place of today's "Your budget {period} now runs {range}" on the first period under the new day.

## 6. Size

Medium-large: about 10 files plus tests, and a schema bump. One PR, one behaviour. It isn't needed for the 15 Dec salary entry.
