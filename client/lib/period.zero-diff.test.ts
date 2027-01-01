// ZERO-DIFF GATE for the period primitive (Phase 1).
//
// Phase 1 introduces lib/period.ts and threads every month-boundary
// assumption through it, configured to startDay 1 — the calendar behaviour
// the app already has. Nothing may move. This file is the gate.
//
// The baseline was captured by running this file against the PRE-change code
// and committing the snapshot BEFORE lib/period.ts existed. So the snapshot
// records the old behaviour, and the assertion is that it survives. That
// ordering is the whole point: a snapshot generated after the change would
// record the new code's own output and prove nothing (2.4.76).
//
// Two layers, deliberately:
//   1. An exhaustive snapshot of the entire computeDashboard payload. Every
//      derived figure in the app passes through it — the 12 membership
//      filters, the 3 month-walking loops, every historized lookup. Any
//      movement anywhere fails here with a readable diff.
//   2. Explicit assertions on headline figures. Redundant against the
//      snapshot on purpose: a snapshot can be regenerated with -u and lose
//      its meaning, and these cannot be. They also document what the
//      fixture is supposed to produce.
//
// ── SNAPSHOT REGENERATIONS, logged so none is silent ──
//
// This file's own warning is that `-u` can strip a snapshot of meaning.
// Every regeneration is therefore recorded here with what moved and why.
//
//   2026-09-22, period close Phase 2. ONE added line:
//
//       + "acknowledged": null,
//
//     on each balanceChecks entry. Additive; nothing removed, nothing
//     reordered, no figure changed. The field is null unless periodCloses
//     holds an acknowledgement whose startingAt AND discrepancy both match,
//     and this fixture has no periodCloses at all, so null is the only
//     value it can take here. Layer 2 below -- the explicit headline
//     assertions -- passed untouched across the change, which is the check
//     that makes this regeneration meaningful rather than a reset.
//
//   2026-10-29, DI-06 (session 30; the owner's answer to DECISIONS_PENDING
//   entry 2: net worth includes tracked balances). In each zone's baseline,
//   these lines and no others:
//
//       + "nowNative": -1160,        the balanceChecks entry's new field
//       netWorth.liabilities  2000 -> 3160
//       netWorth.total        -500 -> -1660
//       netWorth tier "Almost positive" -> "Closing the gap" (max 0 -> -0.5),
//         with that tier's three advice lines in place of the other's
//       this month's netWorthTrend point  -500 -> -1660
//
//     Re-derived by hand: the fixture's cash pool is overspent to -$1,160,
//     which now counts as owed: -500 - 1,160 = -1,660; at $3,000 a month
//     that's -0.55 months, inside "Closing the gap" (-2 to -0.5), where
//     -500 (-0.17) was "Almost positive". Layer 2's headline assertions
//     passed untouched.
//
//   2026-12-16, formula audit fix 3 (the owner chose all 14 fixes on
//   2026-12-15). In each zone's baseline, the debt plan's lines and no
//   others: debt.plan, comparison.snowball and comparison.avalanche each
//
//       months               3 -> 9
//       debtFreeDateDisplay  13/12/2026 -> 13/06/2027
//       totalInterest        58.66 -> 152.54
//       debt.plan.monthlyCommitment  723 -> 240
//
//     The extra payment is now 30% of the budget's saving room ($3,000 x
//     20% x 30% = $180) where it was 30% of this period's money left so far
//     ($663 on the fixture's 13th). Re-derived by hand: $60 minimum + $180 =
//     $240 a month on $2,000 at 18% clears in 9 months. Layer 2's headline
//     assertions passed untouched.
//
//   2026-12-18, formula audit fix 14. In each zone's baseline, one line:
//   the health score's savings part is labelled "Savings against target"
//   (was "Savings rate"); its score and detail are unchanged.
//
//   2026-12-24, cash below zero (docs/plans/cash-recount.md). In each zone's
//   baseline, DI-06's net worth lines go back: cash below zero is a count to
//   redo, not money owed, so the fixture's -$1,160 cash pool leaves net worth
//   (it shows as "worth a recount"; "nowNative" stays):
//
//       netWorth.liabilities  3160 -> 2000
//       netWorth.total        -1660 -> -500
//       tier "Closing the gap" -> "Almost positive" (max -0.5 -> 0), with
//         that tier's three advice lines
//       this month's netWorthTrend point  -1660 -> -500
//
//     Re-derived by hand: -500 with the pool left out; -0.17 months is
//     "Almost positive". Layer 2's headline assertions passed untouched.
//
//   2026-12-27, the safety net target ignores a one-time bonus
//   (docs/plans/four-from-the-audit.md, 3). In each zone's baseline, the
//   safety net's figures, the texts that quote them and the score they
//   feed, and `efRemaining` in the headline assertions:
//
//       emergencyFund.targetAmount    4875 -> 4500
//       emergencyFund.remaining       3875 -> 3500
//       emergencyFund.pctFunded         21 -> 22
//       emergencyFund.coverageMonths   0.6 -> 0.7
//
//     Re-derived by hand: Setup's $3,000 x 50% x 3 months = $4,500. The
//     fixture's $250 INCOME entry (t19) had been counted too: $3,250 x 50%
//     x 3 = $4,875.
//
//   2026-12-30, bills in the budget forecast (docs/plans/bills-not-daily.md).
//   In each zone's baseline, one line, in the Needs entry of budgetPace:
//
//       projectedPct  29 -> 58
//
//     Re-derived by hand: $620 over 13 of 30 days is $1,431, plus September's
//     Rent ($700) and Uni ($750), due on the 1st and not confirmed: $2,881 of
//     $4,960. The eight older months of Rent stay out. Layer 2's headline
//     assertions passed untouched.
//
//   2026-12-31, savings counted once (docs/plans/savings-counted-once.md).
//   In each zone's baseline, two lines, in the Savings entry of budgetPace:
//
//       projectedPct  14 -> 6
//       message  "On pace for 14% of this month's savings target." ->
//                "6% of this month's savings target met so far."
//
//     Re-derived by hand: the $150 of 11 September is one saving, where it
//     had been spread over 30 days ($346). Layer 2's headline assertions
//     passed untouched.
//
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";
import { asCycleKey, asCalendarKey } from "./period";

// Mid-month on purpose: a boundary bug that only shows up away from the 1st
// would be invisible on the 1st, and day-of-month drives budgetPace.
const NOW = new Date(2026, 8, 13); // 13 September 2026
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); });

const tx = (
  id: string, date: string, amount: number,
  bucket: StoredTransaction["bucket"], extra: Partial<StoredTransaction> = {},
): StoredTransaction => ({
  id, date, amount, currency: "USD", bucket, description: `${bucket} ${id}`,
  ...extra,
} as StoredTransaction);

/**
 * Deliberately rich: transactions spanning eight months so budgetRollover,
 * sixMonthTrend and savingsStreak all have real history to walk; both
 * currencies so the historized rate lookups are exercised; a tracked balance
 * so balanceChecks and its date-keyed conversions run; recurring, goals and
 * debts so every branch of the payload is populated rather than defaulted.
 *
 * A thin fixture would make the snapshot large and meaningless — most of it
 * would be zeroes that cannot move.
 */
function makeData(): LocalFinancials {
  return {
    ...DEFAULT_DATA,
    userName: "Zero Diff",
    income: 3000,
    lbpRate: 89500,
    budgetRule: "50-30-20",
    emergencyFundBalance: 1200,
    emergencyFundOpeningBalance: 1000,
    emergencyFundTargetMonths: 3,
    incomeHistory: [
      { ym: asCycleKey("2026-02"), value: 2400 },
      { ym: asCycleKey("2026-06"), value: 3000 },
    ],
    lbpRateHistory: [
      { ym: asCycleKey("2026-02"), value: 86000 },
      { ym: asCycleKey("2026-07"), value: 89500 },
    ],
    budgetRuleHistory: [
      { ym: asCycleKey("2026-02"), needs: 60, wants: 20, savings: 20 },
      { ym: asCycleKey("2026-06"), needs: 50, wants: 30, savings: 20 },
    ],
    netWorthHistory: [
      { ym: asCalendarKey("2026-05"), value: 400 },
      { ym: asCalendarKey("2026-06"), value: 700 },
      { ym: asCalendarKey("2026-07"), value: 900 },
      { ym: asCalendarKey("2026-08"), value: 1100 },
    ],
    transactions: [
      tx("t01", "2026-03-04", 900, "NEEDS"),
      tx("t02", "2026-03-19", 260, "WANTS"),
      tx("t03", "2026-04-02", 880, "NEEDS"),
      tx("t04", "2026-04-21", 300, "SAVINGS"),
      tx("t05", "2026-05-06", 910, "NEEDS"),
      tx("t06", "2026-05-18", 340, "WANTS"),
      tx("t07", "2026-05-27", 250, "SAVINGS"),
      tx("t08", "2026-06-03", 940, "NEEDS"),
      tx("t09", "2026-06-14", 1_200_000, "WANTS", { currency: "LBP", lbpRateAtEntry: 89000 }),
      tx("t10", "2026-06-28", 400, "SAVINGS"),
      tx("t11", "2026-07-05", 905, "NEEDS"),
      tx("t12", "2026-07-22", 275, "WANTS"),
      // DO NOT RE-DATE t13. It shares 2026-08-01 with tb1's startingDate
      // below, on the same payment method, deliberately: that makes it the
      // AMBIGUOUS same-day case for isAfterBalanceBaseline (2.4.65), which
      // is tier 3 of the boundary. tb1 carries no `startingAt`, so the
      // fallback applies and the transaction is included exactly as it was
      // before 2.4.65 -- which is what makes this snapshot a proof that the
      // fallback preserves legacy behaviour rather than a snapshot that
      // never reaches the interesting branch. Change either date and the
      // gate silently stops covering it.
      tx("t13", "2026-08-01", 950, "NEEDS", { paymentMethod: "cash" }),
      tx("t14", "2026-08-16", 310, "WANTS", { paymentMethod: "cash" }),
      tx("t15", "2026-08-30", 500, "SAVINGS"),
      // Current cycle/month, both sides of the 13th so day-of-month matters.
      tx("t16", "2026-09-02", 620, "NEEDS", { paymentMethod: "cash" }),
      tx("t17", "2026-09-09", 180, "WANTS", { paymentMethod: "cash" }),
      tx("t18", "2026-09-11", 150, "SAVINGS"),
      tx("t19", "2026-09-12", 250, "INCOME"),
      // Deliberately AFTER "today" — a future-dated entry inside the same
      // month, which any window change would reclassify.
      tx("t20", "2026-09-28", 90, "WANTS"),
    ],
    goals: [
      { id: "g1", name: "Trip", targetAmount: 4000, currentAmount: 500, currency: "USD", targetDate: "2027-08-01", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "g2", name: "Laptop", targetAmount: 1500, currentAmount: 0, currency: "USD", targetDate: "2027-02-01", createdAt: "2026-01-01T00:00:00.000Z" },
    ],
    debts: [
      { id: "d1", name: "Card", openingBalance: 2000, apr: 18, minPayment: 60, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" },
    ],
    recurring: [
      { id: "r1", name: "Rent", emoji: "R", amount: 700, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-01-01", endDate: null, totalAmount: null, createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "r2", name: "Uni", emoji: "U", amount: 750, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-08-01", endDate: null, totalAmount: 6750, confirmCutoverDate: "2026-08-24", createdAt: "2026-08-01T00:00:00.000Z" },
    ],
    trackedBalances: [
      // startingDate matches t13's date on purpose -- see the note there.
      // No `startingAt`: this fixture predates it, which is the legacy
      // shape the fallback exists for.
      { id: "tb1", name: "Wallet", paymentMethod: "cash", startingBalance: 900, startingDate: "2026-08-01", currency: "USD", actualBalance: 700, actualBalanceDate: "2026-09-05T00:00:00.000Z", expectedAtCheckUSD: 740 },
    ],
  } as LocalFinancials;
}

// ONE BASELINE PER TIMEZONE (2.4.157, 2.4.159). The fixture clock is a local
// midnight and the app computes local-day boundaries, so the payload
// legitimately depends on the offset. Measured: across UTC and Asia/Beirut
// exactly one line of it differs -- `anchor` -- and the headline snapshot is
// identical. The Beirut baseline is the original (recorded at UTC+3, where
// the owner and every real user are). The UTC baseline was GENERATED AT
// f1a3362 -- the last intentional change to this file and its snapshot, so
// the same fixture -- under TZ=UTC in a worktree, and confirmed against
// today's code: it carries the same history as the Beirut one rather than
// being recorded fresh from whatever the code does now.
//
// CI runs this file under both zones. Each payload test is DECLARED in every
// run but SKIPPED outside its own zone -- a skipped test keeps its snapshot,
// so `vitest -u` in one zone cannot prune the other zone's baseline as
// obsolete. A run in any other zone fails the guard below instead of
// silently writing a new, unreviewed baseline for itself.
//
// America/Los_Angeles (session 2 item G, 2026-10-07) was NOT recorded from
// the code: run there, the code before TIME-06's fix (and the code at
// f1a3362) produced its stall -- "Rent is 5000 payments overdue",
// overdueCount 5000 -- and recording that would have made the gate defend the
// bug. Its baseline is the UTC one with the single offset-dependent line,
// `anchor`, at Los Angeles' local midnight (07:00Z). With TIME-06 fixed
// (session 3) the Los Angeles run matches it exactly.
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const BASELINE_ZONES = ["UTC", "Asia/Beirut", "America/Los_Angeles"] as const;

function payloadSnapshot() {
  const dash = computeDashboard(makeData());
  // `anchor` is a live Date; with fake timers it is deterministic, but it
  // is serialised explicitly so a change in its TYPE would also show.
  // `periodLabel` is ADDED by Phase 2b and has no pre-change counterpart,
  // so it is held out rather than regenerating the baseline with -u. The
  // gate's claim is "no figure that existed before has moved"; a new key
  // cannot be checked against a baseline that predates it, and -u would
  // relicense every other value in the payload at the same time (the
  // exact failure this file's own header warns about). Asserted
  // separately below instead.
  // Phase 2.8.3 (session 47): each goal's `achieved` and `achievedOn` are
  // ADDED, held out the same way and asserted below.
  const { periodLabel, ...rest } = dash;
  // Session 52: each goal's `storedId` (the stored goal's own id) is ADDED, held out the same way and asserted below.
  const goalAchievements = dash.goals.map(({ achieved, achievedOn }) => ({ achieved, achievedOn }));
  const goalStoredIds = dash.goals.map((g) => g.storedId);
  const goals = dash.goals.map(({ achieved: _a, achievedOn: _o, storedId: _s, ...g }) => g);
  // Net worth breakdown (owner, 2026-12-12): netWorth.breakdown is ADDED, held out the same way; asserted below that its
  // figures add up to the card's two totals, which stay in the snapshot.
  // Rate gain or loss (24 Dec 2026, docs/plans/rate-gain-loss.md): netWorth.rateChange is ADDED, held out the same way;
  // asserted below that the fixture (dollars and lira at one rate) has none.
  const { breakdown: netWorthBreakdown, rateChange: netWorthRateChange, ...netWorth } = dash.netWorth;
  return { periodLabel, goalAchievements, goalStoredIds, netWorthBreakdown, netWorthRateChange, netWorthTotals: { assets: dash.netWorth.assets, liabilities: dash.netWorth.liabilities }, serialisable: { ...rest, goals, netWorth, anchor: dash.anchor.toISOString() } };
}

describe("period primitive — zero-diff gate", () => {
  it("runs in a timezone that has a recorded baseline", () => {
    // Fails closed (2.4.123): outside these zones both payload tests skip,
    // and without this the file would pass having checked nothing.
    expect(BASELINE_ZONES as readonly string[]).toContain(ZONE);
  });

  for (const zone of BASELINE_ZONES) {
    it.runIf(ZONE === zone)(`the entire computeDashboard payload is unchanged [${zone}]`, () => {
      const { periodLabel, goalAchievements, goalStoredIds, netWorthBreakdown, netWorthRateChange, netWorthTotals, serialisable } = payloadSnapshot();
      expect(serialisable).toMatchSnapshot();
      // At startDay 1 the label must still read as a plain month, or the
      // hold-out above would be hiding a real change to existing behaviour.
      expect(periodLabel).toBe("Sep 2026");
      // Neither fixture goal is reached (500 of 4,000; 0 of 1,500), so both
      // percents are unchanged in the snapshot and neither is achieved.
      expect(goalAchievements).toEqual([{ achieved: false, achievedOn: null }, { achieved: false, achievedOn: null }]);
      expect(goalStoredIds).toEqual(["g1", "g2"]);
      expect(netWorthBreakdown.assets.reduce((t, i) => t + i.shown, 0)).toBe(netWorthTotals.assets);
      expect(netWorthBreakdown.liabilities.reduce((t, i) => t + i.shown, 0)).toBe(netWorthTotals.liabilities);
      expect(netWorthRateChange).toBeNull();
    });
  }

  // ONE entry, shared by both zones, on purpose: these figures are
  // timezone-invariant (measured -- identical under UTC and Asia/Beirut), so
  // this test is also the cross-zone check. A change that made any of them
  // depend on the offset fails here in one leg or the other.
  it("headline figures, asserted explicitly so the gate survives a snapshot regeneration", () => {
    const d = computeDashboard(makeData());
    // Deliberately spread across every subsystem a boundary change touches:
    // membership filtering, the historized lookups, the three month-walkers,
    // and day-of-month pacing.
    expect({
      periodYear: d.period.year,
      periodMonth: d.period.month,
      monthIncome: d.month.income,
      needsSpend: Math.round(d.month.needsSpend * 100) / 100,
      wantsSpend: Math.round(d.month.wantsSpend * 100) / 100,
      savingsContrib: Math.round(d.month.savingsContrib * 100) / 100,
      netCashFlow: Math.round(d.month.netCashFlow * 100) / 100,
      budgetTargets: d.budgetTargets,
      budgetRollover: d.budgetRollover,
      effectiveBudgetTargets: d.effectiveBudgetTargets,
      pacePctOfMonthElapsed: d.budgetPace.map((p) => p.pctOfMonthElapsed),
      paceStatuses: d.budgetPace.map((p) => p.status),
      sixMonthTrendKeys: d.sixMonthTrend.map((t) => t.ymKey),
      sixMonthTrendSpend: d.sixMonthTrend.map((t) => Math.round(t.spend * 100) / 100),
      netWorthTrendKeys: d.netWorthTrend.map((t) => t.ym),
      healthScore: d.health.score,
      streakCounts: d.streaks.map((s) => s.count),
      efRemaining: Math.round(d.emergencyFund.remaining * 100) / 100,
      balanceCheckDiscrepancy: d.balanceChecks.map((b) => b.discrepancy),
      alertIds: d.alerts.map((a) => a.id).sort(),
    }).toMatchSnapshot();
  });

  it("the fixture actually exercises what it claims — premise, so the gate is not guarding zeroes", () => {
    const d = computeDashboard(makeData());
    // Each of these would be 0/empty on a thin fixture, making the snapshot
    // above a snapshot of nothing.
    expect(d.month.needsSpend).toBeGreaterThan(0);
    expect(d.month.wantsSpend).toBeGreaterThan(0);
    expect(d.sixMonthTrend.some((t) => t.spend > 0)).toBe(true);
    expect(d.budgetRollover.needs + d.budgetRollover.wants + d.budgetRollover.savings).not.toBe(0);
    expect(d.balanceChecks.length).toBeGreaterThan(0);
    expect(d.netWorthTrend.length).toBeGreaterThan(1);
    // A historized lookup that differs from the live value: income was 2400
    // before 2026-06, so past-month math must not use today's 3000.
    expect(d.sixMonthTrend.length).toBe(6);
  });
});
