// Payday change in the cycle you're in (owner, 2026-12-14: "I was paid on 26 nov not 27 so I want to update the current
// cycle not the upcoming one", then "Build it"; docs/plans/payday-change-this-cycle.md).
// Setup can also start the cycle in force on the new day, when that day has come and is after the cycle before's start.
// The entry goes at the current cycle's key; only the cycle before changes length. Off while the cycle before is closed.
// Perturbations (each turns a test here red): writing the entry at the next key; keeping a waiting change after it;
// offering it for a day not yet come, or one that would move today into another cycle; offering it over a closed cycle.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  DEFAULT_DATA, PAYDAY_LOG_FROM_START, paydayOf, changePaydayPatch, paydayThisCycle, isoLocalDay, salaryDayFor,
  earlySalaryPatch, type LocalFinancials, type PeriodClose,
} from "./localData";
import { asCycleKey, cycleBounds, cycleKeyForISO, currentCycleKey } from "./period";

const NOW = new Date(2026, 11, 15, 12, 0); // 15 December 2026, local noon: inside 27 Nov - 26 Dec
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

const log27 = [{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }];
function data(over: Partial<LocalFinancials> = {}): LocalFinancials {
  return { ...DEFAULT_DATA, income: 3200, cycleStartDay: 27, paydayLog: log27, transactions: [], ...over } as LocalFinancials;
}
const k = (s: string) => asCycleKey(s);
const thisCycle = (d: LocalFinancials, day: number): LocalFinancials => ({ ...d, ...changePaydayPatch(d, day, NOW, { thisCycle: true }) });
const nextCycle = (d: LocalFinancials, day: number): LocalFinancials => ({ ...d, ...changePaydayPatch(d, day, NOW) });
const bounds = (d: LocalFinancials, key: string) => {
  const b = cycleBounds(k(key), paydayOf(d));
  return [isoLocalDay(b.start), isoLocalDay(new Date(b.end.getTime() - 1))];
};

describe("the owner's case: 27th to the 26th on 15 Dec, from this cycle", () => {
  it("this cycle runs 26 Nov to 25 Dec; the cycle before ends 25 Nov; older cycles keep their dates", () => {
    const after = thisCycle(data(), 26);
    expect(after.paydayLog).toEqual([...log27, { fromKey: k("2026-11"), day: 26 }]);
    expect(after.cycleStartDay).toBe(26);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-26", "2026-12-25"]);
    expect(bounds(after, "2026-10")).toEqual(["2026-10-27", "2026-11-25"]);
    expect(bounds(after, "2026-09")).toEqual(["2026-09-27", "2026-10-26"]);
    expect(bounds(after, "2026-12")).toEqual(["2026-12-26", "2027-01-25"]);
    expect(cycleKeyForISO("2026-11-26", paydayOf(after))).toBe("2026-11");
    expect(currentCycleKey(new Date(), paydayOf(after))).toBe("2026-11");
  });

  it("replaces the change already waiting from 26 Dec", () => {
    const waiting = nextCycle(data(), 26);
    expect(waiting.paydayLog).toEqual([...log27, { fromKey: k("2026-12"), day: 26 }]);
    expect(thisCycle(waiting, 26).paydayLog).toEqual([...log27, { fromKey: k("2026-11"), day: 26 }]);
  });

  it("changing back from this cycle restores the log as it was", () => {
    const after = thisCycle(data(), 26);
    expect(thisCycle(after, 27).paydayLog).toEqual(log27);
    expect(bounds(thisCycle(after, 27), "2026-11")).toEqual(["2026-11-27", "2026-12-26"]);
  });

  it("this cycle's salary is counted from 26 Nov, and a salary on 15 Dec still counts early for the cycle from 26 Dec", () => {
    const after = { ...data({ salaryIntoBalanceId: "b1" }), ...changePaydayPatch(data(), 26, NOW, { thisCycle: true }) } as LocalFinancials;
    expect(salaryDayFor(after, k("2026-11"))).toBe("2026-11-26");
    const early = earlySalaryPatch(after, "2026-12-15", NOW.toISOString());
    expect(early?.salaryArrivals).toEqual([{ key: k("2026-12"), day: "2026-12-15" }]);
    expect(salaryDayFor({ ...after, ...early! }, k("2026-12"))).toBe("2026-12-15");
  });
});

describe("when 'from this cycle' is offered", () => {
  it("offered for the 26th: names this cycle's start, and the cycle before as it would end", () => {
    expect(paydayThisCycle(data(), 26, NOW)).toEqual({ start: "2026-11-26", end: "2026-12-25", prevKey: k("2026-10"), prevClosed: false });
  });

  it("not offered for the day in force, or a day that would move today into the next cycle", () => {
    expect(paydayThisCycle(data(), 27, NOW)).toBeNull(); // already the day in force
    expect(paydayThisCycle(data(), 10, NOW)).toBeNull(); // 10 Nov: the next cycle would start 10 Dec, before today
    expect(paydayThisCycle(data(), 1, NOW)).toBeNull(); // 1 Nov: the next cycle would start 1 Dec, before today
  });

  it("a later day is offered while it has come: the 28th starts this cycle on 28 Nov", () => {
    expect(paydayThisCycle(data(), 28, NOW)?.start).toBe("2026-11-28");
    const after = thisCycle(data(), 28);
    expect(bounds(after, "2026-10")).toEqual(["2026-10-27", "2026-11-27"]);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-28", "2026-12-27"]);
  });

  it("not offered early in a cycle, before the new day has come", () => {
    const early = new Date(2026, 10, 27, 12, 0); // 27 Nov, the cycle's first day
    vi.setSystemTime(early);
    expect(paydayThisCycle(data(), 28, early)).toBeNull(); // 28 Nov hasn't come
    expect(paydayThisCycle(data(), 26, early)?.start).toBe("2026-11-26");
  });

  it("the patch without the option is today's rule, unchanged", () => {
    expect(nextCycle(data(), 26).paydayLog).toEqual([...log27, { fromKey: k("2026-12"), day: 26 }]);
  });

  it("asked for where it isn't offered, the patch falls back to today's rule", () => {
    expect(thisCycle(data(), 10).paydayLog).toEqual(nextCycle(data(), 10).paydayLog);
  });
});

describe("the cycle before is closed", () => {
  const closeOct = {
    id: "c1", cycleKey: k("2026-10"), startDayAtClose: 27, rangeStart: "2026-10-27", rangeEnd: "2026-11-26",
    closedAt: "2026-11-27T08:00:00.000Z", accounts: [],
  } as unknown as PeriodClose;

  it("offered as closed, so the screen can say to reopen it, and the patch keeps today's rule", () => {
    const d = data({ periodCloses: [closeOct] });
    expect(paydayThisCycle(d, 26, NOW)).toEqual({ start: "2026-11-26", end: "2026-12-25", prevKey: k("2026-10"), prevClosed: true });
    expect(thisCycle(d, 26).paydayLog).toEqual([...log27, { fromKey: k("2026-12"), day: 26 }]);
  });

  it("a reopened close doesn't count", () => {
    const d = data({ periodCloses: [{ ...closeOct, reopenedAt: "2026-12-01T08:00:00.000Z" } as PeriodClose] });
    expect(paydayThisCycle(d, 26, NOW)?.prevClosed).toBe(false);
    expect(thisCycle(d, 26).paydayLog).toEqual([...log27, { fromKey: k("2026-11"), day: 26 }]);
  });
});
