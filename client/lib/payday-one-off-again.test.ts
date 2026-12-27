// "I got paid today", back to the usual payday, a second time (docs/plans/four-from-the-list.md, 7). With payday the
// 26th and a salary on 18 Dec, this cycle runs 18 Dec - 25 Jan. A salary on 24 Jan offered "back to the 18th", the day
// of the cycle in force, and saved the 18th as the payday. It goes back to the 26th.
// Perturbations (each turns a test here red): taking the cycle in force's day as the usual one; taking a waiting change
// as the usual payday where this cycle has no first day of its own; taking a month with no period (day 0) as usual.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  DEFAULT_DATA, PAYDAY_LOG_FROM_START, paydayOf, paidTodayOneOff, paidTodayPatch, isoLocalDay,
  type LocalFinancials, type PaydayEntry,
} from "./localData";
import { asCycleKey, cycleBounds } from "./period";

afterEach(() => { vi.useRealTimers(); });
const at = (y: number, m: number, d: number) => {
  const now = new Date(y, m - 1, d, 12);
  vi.useFakeTimers({ now, toFake: ["Date"] });
  return now;
};
const k = (s: string) => asCycleKey(s);
const data = (day: number, extra: PaydayEntry[] = []) =>
  ({ ...DEFAULT_DATA, income: 3200, cycleStartDay: day, paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day }, ...extra], transactions: [] }) as LocalFinancials;
const oneOff = (d: LocalFinancials, now: Date) => ({ ...d, ...paidTodayPatch(d, now, { oneOff: true })! }) as LocalFinancials;
const bounds = (d: LocalFinancials, key: string) => {
  const b = cycleBounds(k(key), paydayOf(d));
  return [isoLocalDay(b.start), isoLocalDay(new Date(b.end.getTime() - 1))];
};
const paid18Dec = () => oneOff(data(26), at(2026, 12, 18));

describe("paid 18 Dec, back to the 26th, then paid early again", () => {
  it("24 Jan: back to the 26th, and Setup's payday stays the 26th", () => {
    const first = paid18Dec();
    const now = at(2027, 1, 24);
    expect(paidTodayOneOff(first, now)).toEqual({ usual: 26, end: "2027-02-25" });
    const after = oneOff(first, now);
    expect(after.cycleStartDay).toBe(26);
    expect(bounds(after, "2026-12")).toEqual(["2026-12-18", "2027-01-23"]);
    expect(bounds(after, "2027-01")).toEqual(["2027-01-24", "2027-02-25"]);
    expect(bounds(after, "2027-02")).toEqual(["2027-02-26", "2027-03-25"]);
  });

  it("22 Dec: the day of this cycle put right, and the next still starts on 26 Jan", () => {
    const first = paid18Dec();
    const after = oneOff(first, at(2026, 12, 22));
    expect(bounds(after, "2026-12")).toEqual(["2026-12-22", "2027-01-25"]);
    expect(bounds(after, "2027-01")).toEqual(["2027-01-26", "2027-02-25"]);
    expect(after.cycleStartDay).toBe(26);
  });

  it("a third time, 24 Feb: still the 26th", () => {
    const second = oneOff(paid18Dec(), at(2027, 1, 24));
    expect(paidTodayOneOff(second, at(2027, 2, 24))).toEqual({ usual: 26, end: "2027-03-25" });
  });

  it("payday the 5th, paid 28 Dec, then 28 Jan: back to the 5th", () => {
    const first = oneOff(data(5), at(2026, 12, 28));
    const now = at(2027, 1, 28);
    expect(paidTodayOneOff(first, now)).toEqual({ usual: 5, end: "2027-03-04" });
    expect(bounds(oneOff(first, now), "2027-02")).toEqual(["2027-01-28", "2027-03-04"]);
  });
});

describe("as before", () => {
  it("keeping the 18th makes the 18th the usual payday", () => {
    const d = data(26);
    const kept = { ...d, ...paidTodayPatch(d, at(2026, 12, 18))! } as LocalFinancials;
    expect(paidTodayOneOff(kept, at(2027, 1, 15))?.usual).toBe(18);
  });

  it("a payday change still waiting is dropped, back to the payday in force", () => {
    const now = at(2027, 1, 20);
    const d = data(26, [{ fromKey: k("2027-01"), day: 0 }, { fromKey: k("2027-02"), day: 5 }]);
    expect(paidTodayOneOff(d, now)?.usual).toBe(26);
  });
});
