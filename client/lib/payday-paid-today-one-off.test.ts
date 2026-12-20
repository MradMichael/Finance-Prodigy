// "I got paid today" as a one-off (owner, 2026-12-20: "Build, one-off first"; docs/plans/payday-gaps.md, fix 1). An
// early or late salary starts a cycle today, and the usual payday comes back next month: on 15 Dec with payday the
// 26th, this cycle runs 15 Dec - 25 Jan and the next from 26 Jan. "Keep" stays as before (later months follow today).
// Perturbations (each turns a test here red): writing next month's entry at the new day instead of the usual one;
// changing Setup's payday field to today's day; saving over a closed cycle; offering it on the day a cycle starts.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  DEFAULT_DATA, PAYDAY_LOG_FROM_START, paydayOf, paidTodayOneOff, paidTodayPatch, isoLocalDay, salaryDayFor,
  type LocalFinancials, type PeriodClose,
} from "./localData";
import { asCycleKey, cycleBounds, currentCycleKey } from "./period";

afterEach(() => { vi.useRealTimers(); });
const at = (d: Date) => { vi.useFakeTimers({ now: d, toFake: ["Date"] }); return d; };
const k = (s: string) => asCycleKey(s);
const log26 = [{ fromKey: PAYDAY_LOG_FROM_START, day: 26 }];
const data = (over: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 2000, cycleStartDay: 26, paydayLog: log26, transactions: [], ...over }) as LocalFinancials;
const oneOff = (d: LocalFinancials, now: Date): LocalFinancials => ({ ...d, ...paidTodayPatch(d, now, { oneOff: true })! });
const bounds = (d: LocalFinancials, key: string) => {
  const b = cycleBounds(k(key), paydayOf(d));
  return [isoLocalDay(b.start), isoLocalDay(new Date(b.end.getTime() - 1))];
};
const close = (key: string, start: string, end: string) =>
  ({ id: "c1", cycleKey: k(key), startDayAtClose: 26, rangeStart: start, rangeEnd: end, closedAt: "2026-12-20T08:00:00.000Z", accounts: [] }) as unknown as PeriodClose;

describe("paid early: 15 Dec, payday the 26th", () => {
  it("offers a one-off that runs this cycle to the day before the usual payday next month", () => {
    const now = at(new Date(2026, 11, 15, 12));
    expect(paidTodayOneOff(data(), now)).toEqual({ usual: 26, end: "2027-01-25" });
  });

  it("saves today's month at the 15th and next month back at the 26th; the payday field stays the 26th", () => {
    const now = at(new Date(2026, 11, 15, 12));
    const after = oneOff(data(), now);
    expect(after.paydayLog).toEqual([...log26, { fromKey: k("2026-12"), day: 15 }, { fromKey: k("2027-01"), day: 26 }]);
    expect(after.cycleStartDay).toBe(26);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-26", "2026-12-14"]);
    expect(bounds(after, "2026-12")).toEqual(["2026-12-15", "2027-01-25"]);
    expect(bounds(after, "2027-01")).toEqual(["2027-01-26", "2027-02-25"]);
    expect(currentCycleKey(now, paydayOf(after))).toBe("2026-12");
  });

  it("the salary is counted on the new cycle's first day", () => {
    const now = at(new Date(2026, 11, 15, 12));
    expect(salaryDayFor(oneOff(data({ salaryIntoBalanceId: "b1" }), now), k("2026-12"))).toBe("2026-12-15");
  });

  it("keep is unchanged: later months follow the 15th and the field shows it", () => {
    const now = at(new Date(2026, 11, 15, 12));
    const kept = { ...data(), ...paidTodayPatch(data(), now)! } as LocalFinancials;
    expect(kept.paydayLog).toEqual([...log26, { fromKey: k("2026-12"), day: 15 }]);
    expect(kept.cycleStartDay).toBe(15);
    expect(bounds(kept, "2027-01")).toEqual(["2027-01-15", "2027-02-14"]);
  });

  it("a payday change still waiting is dropped, as with keep", () => {
    const now = at(new Date(2026, 11, 15, 12));
    const after = oneOff(data({ paydayLog: [...log26, { fromKey: k("2027-03"), day: 10 }] }), now);
    expect(after.paydayLog).toEqual([...log26, { fromKey: k("2026-12"), day: 15 }, { fromKey: k("2027-01"), day: 26 }]);
  });
});

describe("paid late: 28 Jan, while the cycle from 26 Jan runs", () => {
  it("this cycle runs 28 Jan - 25 Feb; the cycle before runs on to 27 Jan", () => {
    const now = at(new Date(2027, 0, 28, 12));
    expect(paidTodayOneOff(data(), now)).toEqual({ usual: 26, end: "2027-02-25" });
    const after = oneOff(data(), now);
    expect(after.paydayLog).toEqual([...log26, { fromKey: k("2027-01"), day: 28 }, { fromKey: k("2027-02"), day: 26 }]);
    expect(bounds(after, "2026-12")).toEqual(["2026-12-26", "2027-01-27"]);
    expect(bounds(after, "2027-01")).toEqual(["2027-01-28", "2027-02-25"]);
  });
});

describe("not offered", () => {
  it("on the day a cycle starts", () => {
    const now = at(new Date(2027, 0, 26, 12));
    expect(paidTodayOneOff(data(), now)).toBeNull();
    expect(paidTodayPatch(data(), now, { oneOff: true })).toBeNull();
  });

  it("while the cycle before is closed", () => {
    const now = at(new Date(2027, 0, 28, 12));
    const d = data({ periodCloses: [close("2026-12", "2026-12-26", "2027-01-25")] });
    expect(paidTodayPatch(d, now, { oneOff: true })).toBeNull();
  });
});
