// 2.4.143, Fix A (docs/plans/close-ended-cycle.md): Balance Check closes the cycle that has just ended, never the one
// you're in. Closing the cycle you're in pinned every baseline to a moment that hadn't come, so entries logged after
// the close dropped out of Expected until the cycle ended (live, 18 Dec 2026: $5 of cash left Expected at $250).
//
// Perturbations (each turns a test here red): closableCycleKey returning the current cycle; planClose without its
// "not ended yet" refusal; canReopen still bounded to the current cycle; unclosedCycles starting at the period before
// the current one; closableCycleKey ignoring the activity rule.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  DEFAULT_DATA, PAYDAY_LOG_FROM_START, changePaydayPatch, closableCycleKey, planClose, canReopen,
  reopenCycle, unclosedCycles, paydayOf, isoLocalDay,
  type LocalFinancials, type TrackedBalance, type StoredTransaction,
} from "./localData";
import { computeDashboard } from "./computeDashboard";
import { asCycleKey, cycleBounds, cycleCloseInstant, currentCycleKey } from "./period";

const START_DAY = 27;
const NOW = new Date(2026, 11, 18, 20, 0); // 18 Dec 2026, local: inside 27 Nov - 26 Dec, so 27 Oct - 26 Nov has ended
const ENDED = asCycleKey("2026-10");
const CURRENT = asCycleKey("2026-11");

const TB = (over: Partial<TrackedBalance> = {}): TrackedBalance => ({
  id: "tb1", name: "Cash", paymentMethod: "cash",
  startingBalance: 300, startingDate: "2026-10-01", startingAt: "2026-10-01T09:00:00.000Z",
  currency: "USD", ...over,
});
const data = (over: Partial<LocalFinancials> = {}): LocalFinancials =>
  ({ ...DEFAULT_DATA, income: 3000, cycleStartDay: START_DAY, trackedBalances: [TB()], transactions: [], ...over } as LocalFinancials);
const entry = (tb: TrackedBalance, actual: number, expectedAtClose: number) =>
  ({ tb, actual, actualUSD: actual, expectedAtClose });
const cash = (id: string, date: string, amount: number, createdAt: string): StoredTransaction =>
  ({ id, date, amount, currency: "USD", bucket: "NEEDS", category: "Food", description: "Lunch", paymentMethod: "cash", createdAt } as StoredTransaction);

/** Close `cycleKey` through planClose and apply its one write. */
function closedAt(d: LocalFinancials, cycleKey: ReturnType<typeof asCycleKey>, now: Date, actual = 250): LocalFinancials {
  const patch = planClose(d, cycleKey, [entry(d.trackedBalances[0], actual, 300)], [], now);
  if (!patch) throw new Error("premise: the close was refused");
  return { ...d, ...patch };
}

describe("1. closableCycleKey: the most recent cycle that has ended", () => {
  it("on 18 Dec it is 27 Oct - 26 Nov, not the cycle you're in", () => {
    expect(currentCycleKey(NOW, START_DAY)).toBe(CURRENT); // premise
    expect(closableCycleKey(data(), NOW)).toBe(ENDED);
  });

  it("on a cycle's last day that cycle isn't offered; the next morning it is", () => {
    expect(closableCycleKey(data(), new Date(2026, 11, 26, 23, 30))).toBe(ENDED);
    expect(closableCycleKey(data(), new Date(2026, 11, 27, 0, 30))).toBe(CURRENT);
  });

  it("is null when nothing tracked is dated on or before that cycle's last day", () => {
    // An account opened this cycle has nothing to close yet: the unclosed list's own activity rule.
    expect(closableCycleKey(data({ trackedBalances: [TB({ startingDate: "2026-12-01", startingAt: "2026-12-01T09:00:00.000Z" })] }), NOW)).toBeNull();
    expect(closableCycleKey(data({ trackedBalances: [TB({ startingDate: "2026-11-26", startingAt: "2026-11-26T09:00:00.000Z" })] }), NOW)).toBe(ENDED);
    // Nothing dated at all (only a fund's opening balance): nothing says the account is newer, so it is offered.
    expect(closableCycleKey(data({ trackedBalances: [], emergencyFundOpeningBalance: 500 }), NOW)).toBe(ENDED);
    // Once closed it stays the button's cycle, though the close's own correction row is dated after it.
    const efOnly = data({ trackedBalances: [], emergencyFundOpeningBalance: 500 });
    const closedEf = { ...efOnly, ...planClose(efOnly, ENDED, [], [{ key: "ef", counted: 450 }], NOW)! } as LocalFinancials;
    expect(closedEf.transactions).toHaveLength(1); // premise: the correction row, dated 18 Dec
    expect(closableCycleKey(closedEf, NOW)).toBe(ENDED);
    // A transaction dated inside the ended cycle counts as activity too.
    expect(closableCycleKey(data({
      trackedBalances: [TB({ startingDate: "2026-12-01", startingAt: "2026-12-01T09:00:00.000Z" })],
      transactions: [cash("t1", "2026-11-10", 5, "2026-11-10T09:00:00.000Z")],
    }), NOW)).toBe(ENDED);
  });

  it("follows a payday change that stretches the cycle you're in", () => {
    // 12 Dec: payday moves from the 27th to the 1st, so 27 Nov - 31 Dec is one period (docs/plans/payday-change-long-period.md).
    const before = data({ paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }] });
    const moved = { ...before, ...changePaydayPatch(before, 1, new Date(2026, 11, 12, 12, 0)) } as LocalFinancials;
    const b = cycleBounds(CURRENT, paydayOf(moved));
    expect([isoLocalDay(b.start), isoLocalDay(new Date(b.end.getTime() - 1))]).toEqual(["2026-11-27", "2026-12-31"]); // premise
    // 28 Dec, past the old payday: the long period hasn't ended, so the ended one is still 27 Oct - 26 Nov.
    expect(closableCycleKey(moved, new Date(2026, 11, 28, 12, 0))).toBe(ENDED);
    // 2 Jan: the long period has ended and is the one to close.
    expect(closableCycleKey(moved, new Date(2027, 0, 2, 12, 0))).toBe(CURRENT);
  });
});

describe("2. planClose", () => {
  it("refuses a cycle that hasn't ended, writing nothing", () => {
    const d = data();
    expect(planClose(d, CURRENT, [entry(d.trackedBalances[0], 250, 300)], [], NOW)).toBeNull();
  });

  it("refuses on the cycle's last day too, a moment before it ends", () => {
    const d = data();
    const lastMinute = new Date(new Date(cycleCloseInstant(CURRENT, START_DAY)).getTime() - 60_000);
    expect(planClose(d, CURRENT, [entry(d.trackedBalances[0], 250, 300)], [], lastMinute)).toBeNull();
  });

  it("refuses a cycle that is already closed", () => {
    const once = closedAt(data(), ENDED, NOW);
    expect(planClose(once, ENDED, [entry(once.trackedBalances[0], 240, 250)], [], NOW)).toBeNull();
  });

  it("closes an ended cycle in one write, its baseline at that cycle's end, which has passed", () => {
    const out = closedAt(data(), ENDED, NOW);
    const at = cycleCloseInstant(ENDED, START_DAY);
    expect(out.trackedBalances[0].startingAt).toBe(at);
    expect(out.trackedBalances[0].startingBalance).toBe(250);
    expect(at < NOW.toISOString()).toBe(true);
    expect(out.periodCloses).toHaveLength(1);
    expect(out.periodCloses![0].cycleKey).toBe(ENDED);
    expect(out.periodCloses![0].accounts[0].anchoredAt).toBe(at);
    expect(out.periodCloses![0].closedAt).toBe(NOW.toISOString());
  });
});

describe("3. the live case: an entry logged after a close counts", () => {
  afterEach(() => { vi.useRealTimers(); });
  it("$5 of cash logged on the day of the close takes $5 off Expected", () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const out = closedAt(data(), ENDED, NOW);
    const expected = (d: LocalFinancials) => computeDashboard(d).balanceChecks.find((b) => b.id === "tb1")!.expected;
    const withLunch = { ...out, transactions: [cash("t5", "2026-12-18", 5, new Date(2026, 11, 18, 20, 5).toISOString())] };
    expect(expected(withLunch)).toBe(expected(out) - 5);
  });
});

describe("4. canReopen: until the next payday passes", () => {
  it("allows a reopen while the closed cycle is the most recent one that ended", () => {
    const out = closedAt(data(), ENDED, NOW);
    expect(canReopen(out, ENDED, NOW).ok).toBe(true);
    expect(canReopen(out, ENDED, new Date(2026, 11, 26, 23, 30)).ok).toBe(true);
    expect(reopenCycle(out, ENDED, NOW)).not.toBeNull();
  });

  it("refuses once the next cycle has ended too", () => {
    const out = closedAt(data(), ENDED, NOW);
    const r = canReopen(out, ENDED, new Date(2026, 11, 27, 0, 30));
    expect(!r.ok && r.reason).toBe("not-latest");
    expect(reopenCycle(out, ENDED, new Date(2026, 11, 27, 0, 30))).toBeNull();
  });
});

describe("5. the unclosed list never lists the button's cycle", () => {
  it("starts at the cycle before it", () => {
    // A close two cycles back starts the list (nothing is listed before a first close).
    const twoBack = asCycleKey("2026-09");
    // A transaction in August opens the list's window there (a close moves the balance's own start date forward).
    const d = closedAt(data({ transactions: [cash("t-aug", "2026-08-05", 5, "2026-08-05T09:00:00.000Z")] }), twoBack, NOW);
    const keys = unclosedCycles(d, NOW).rows.map((r) => r.cycleKey);
    expect(keys).not.toContain(ENDED);
    expect(keys).not.toContain(CURRENT);
    expect(keys).toContain(asCycleKey("2026-08"));
  });
});
