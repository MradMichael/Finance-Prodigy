// "I got paid today" when the payday is early in the month (docs/plans/four-from-the-list.md, 6): with payday the 5th,
// a salary on 28 Dec is January's, a week early. The cycle from 5 Dec ends on the 27th and the new one starts on the
// 28th. It used to count as December's, 23 days late: the old cycle ran 53 days, from 5 Nov.
// Perturbations (each turns a test here red): always taking the paid day's own month; always taking the next month in
// the second half of a month; comparing the two paydays the wrong way round; not skipping a month with no period.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  DEFAULT_DATA, PAYDAY_LOG_FROM_START, paydayOf, paidToday, paidTodayPatch, paidTodayOneOff, isoLocalDay,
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
const bounds = (d: LocalFinancials, key: string) => {
  const b = cycleBounds(k(key), paydayOf(d));
  return [isoLocalDay(b.start), isoLocalDay(new Date(b.end.getTime() - 1))];
};

describe("payday the 5th, paid 28 Dec", () => {
  it("one-off: the cycle from 5 Dec ends the day before, and the next payday is 5 Feb", () => {
    const now = at(2026, 12, 28);
    const d = data(5);
    expect(paidTodayOneOff(d, now)).toEqual({ usual: 5, end: "2027-02-04" });
    const after = { ...d, ...paidTodayPatch(d, now, { oneOff: true })! } as LocalFinancials;
    expect(bounds(after, "2026-11")).toEqual(["2026-11-05", "2026-12-04"]);
    expect(bounds(after, "2026-12")).toEqual(["2026-12-05", "2026-12-27"]);
    expect(bounds(after, "2027-01")).toEqual(["2026-12-28", "2027-02-04"]);
    expect(bounds(after, "2027-02")).toEqual(["2027-02-05", "2027-03-04"]);
    expect(after.cycleStartDay).toBe(5);
  });

  it("keeping the 28th: the new cycle runs 28 Dec - 27 Jan", () => {
    const now = at(2026, 12, 28);
    const d = data(5);
    const after = { ...d, ...paidTodayPatch(d, now)! } as LocalFinancials;
    expect(bounds(after, "2026-12")).toEqual(["2026-12-05", "2026-12-27"]);
    expect(bounds(after, "2027-01")).toEqual(["2026-12-28", "2027-01-27"]);
    expect(after.cycleStartDay).toBe(28);
  });

  it("the same when it's told a day later", () => {
    const now = at(2026, 12, 29);
    expect(paidToday(data(5), now, "2026-12-28")).toMatchObject({ key: k("2027-01"), prevKey: k("2026-12") });
  });
});

describe("the nearer payday decides", () => {
  it.each([
    ["payday the 5th, paid 10 Dec: December's, late", 5, [2026, 12, 10], "2026-12"],
    ["payday the 5th, paid 19 Dec: 14 days late, 17 days early", 5, [2026, 12, 19], "2026-12"],
    ["payday the 5th, paid 3 Jan: January's, early", 5, [2027, 1, 3], "2027-01"],
    ["payday the 10th, paid 27 Dec: 17 days late, 14 days early", 10, [2026, 12, 27], "2027-01"],
    ["payday the 26th, paid 15 Dec: December's, early", 26, [2026, 12, 15], "2026-12"],
    ["payday the 26th, paid 28 Jan: January's, late", 26, [2027, 1, 28], "2027-01"],
  ] as const)("%s", (_name, day, [y, m, d], key) => {
    const now = at(y, m, d);
    expect(paidToday(data(day), now)?.key).toBe(k(key));
  });

  it("a next month with no period of its own is never the one picked", () => {
    const now = at(2026, 12, 28);
    const d = data(5, [{ fromKey: k("2027-01"), day: 0 }, { fromKey: k("2027-02"), day: 20 }]);
    expect(paidToday(d, now)?.key).toBe(k("2026-12"));
  });
});
