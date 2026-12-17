// A payday for each month, set when the salary comes (owner, 2026-12-17: "I want each month to have a payday and the
// cycle begin the payday", "By default it's last month but the user can update it", then "Build it";
// docs/plans/payday-paid-today.md). "I got paid today" makes today the payday of today's month: that month's cycle
// starts today and later months follow it. Off while the cycle that would change length is closed, and when today
// already starts a cycle.
// Perturbations (each turns a test here red): writing the entry at the cycle in force's key instead of today's month;
// keeping a change still waiting after it; offering it on the day a cycle already starts; saving over a closed cycle.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  DEFAULT_DATA, PAYDAY_LOG_FROM_START, paydayOf, paidToday, paidTodayPatch, isoLocalDay, salaryDayFor,
  type LocalFinancials, type PeriodClose,
} from "./localData";
import { asCycleKey, cycleBounds, currentCycleKey } from "./period";

afterEach(() => { vi.useRealTimers(); });
const at = (d: Date) => { vi.useFakeTimers({ now: d, toFake: ["Date"] }); return d; };
let EARLY: Date, LATE: Date, ON_TIME: Date;
beforeEach(() => {
  EARLY = new Date(2027, 0, 24, 12, 0); // 24 Jan 2027: inside 26 Dec - 25 Jan
  LATE = new Date(2027, 0, 28, 12, 0); // 28 Jan 2027: inside 26 Jan - 25 Feb
  ON_TIME = new Date(2027, 0, 26, 12, 0); // 26 Jan 2027: a cycle starts today
});

const log26 = [{ fromKey: PAYDAY_LOG_FROM_START, day: 26 }];
function data(over: Partial<LocalFinancials> = {}): LocalFinancials {
  return { ...DEFAULT_DATA, income: 3200, cycleStartDay: 26, paydayLog: log26, transactions: [], ...over } as LocalFinancials;
}
const k = (s: string) => asCycleKey(s);
const apply = (d: LocalFinancials, now: Date): LocalFinancials => ({ ...d, ...paidTodayPatch(d, now)! });
const bounds = (d: LocalFinancials, key: string) => {
  const b = cycleBounds(k(key), paydayOf(d));
  return [isoLocalDay(b.start), isoLocalDay(new Date(b.end.getTime() - 1))];
};
const close = (key: string, start: string, end: string, reopenedAt?: string) =>
  ({ id: "c1", cycleKey: k(key), startDayAtClose: 26, rangeStart: start, rangeEnd: end, closedAt: "2027-01-27T08:00:00.000Z", accounts: [], ...(reopenedAt ? { reopenedAt } : {}) }) as unknown as PeriodClose;

describe("paid early: 24 Jan, while the cycle 26 Dec - 25 Jan runs", () => {
  it("offers a new cycle from today, and names the cycle before as it would then end", () => {
    at(EARLY);
    expect(paidToday(data(), EARLY)).toEqual({ key: k("2027-01"), start: "2027-01-24", end: "2027-02-23", prevKey: k("2026-12"), prevClosed: false });
  });

  it("saves today's month at the 24th: the cycle before ends 23 Jan, this one is in force, February follows the 24th", () => {
    at(EARLY);
    const after = apply(data(), EARLY);
    expect(after.paydayLog).toEqual([...log26, { fromKey: k("2027-01"), day: 24 }]);
    expect(after.cycleStartDay).toBe(24);
    expect(bounds(after, "2026-12")).toEqual(["2026-12-26", "2027-01-23"]);
    expect(bounds(after, "2027-01")).toEqual(["2027-01-24", "2027-02-23"]);
    expect(bounds(after, "2027-02")).toEqual(["2027-02-24", "2027-03-23"]);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-26", "2026-12-25"]);
    expect(currentCycleKey(new Date(), paydayOf(after))).toBe("2027-01");
  });

  it("the salary for the new cycle is counted on its first day", () => {
    at(EARLY);
    const after = apply(data({ salaryIntoBalanceId: "b1" }), EARLY);
    expect(salaryDayFor(after, k("2027-01"))).toBe("2027-01-24");
  });

  it("drops a payday change still waiting after today's month", () => {
    at(EARLY);
    const waiting = data({ paydayLog: [...log26, { fromKey: k("2027-03"), day: 10 }] });
    expect(apply(waiting, EARLY).paydayLog).toEqual([...log26, { fromKey: k("2027-01"), day: 24 }]);
  });
});

describe("paid late: 28 Jan, while the cycle from 26 Jan runs", () => {
  it("starts this cycle today; the cycle before runs on to 27 Jan", () => {
    at(LATE);
    expect(paidToday(data(), LATE)).toEqual({ key: k("2027-01"), start: "2027-01-28", end: "2027-02-27", prevKey: k("2026-12"), prevClosed: false });
    const after = apply(data(), LATE);
    expect(after.paydayLog).toEqual([...log26, { fromKey: k("2027-01"), day: 28 }]);
    expect(bounds(after, "2026-12")).toEqual(["2026-12-26", "2027-01-27"]);
    expect(bounds(after, "2027-01")).toEqual(["2027-01-28", "2027-02-27"]);
    expect(currentCycleKey(new Date(), paydayOf(after))).toBe("2027-01");
  });
});

describe("paid on time", () => {
  it("not offered on the day a cycle already starts, and the patch changes nothing", () => {
    at(ON_TIME);
    expect(paidToday(data(), ON_TIME)).toBeNull();
    expect(paidTodayPatch(data(), ON_TIME)).toBeNull();
  });
});

describe("the cycle that would change length is closed", () => {
  it("late: the cycle before is closed, so it is named and nothing is saved", () => {
    at(LATE);
    const d = data({ periodCloses: [close("2026-12", "2026-12-26", "2027-01-25")] });
    expect(paidToday(d, LATE)?.prevClosed).toBe(true);
    expect(paidTodayPatch(d, LATE)).toBeNull();
  });

  it("a reopened close doesn't count", () => {
    at(LATE);
    const d = data({ periodCloses: [close("2026-12", "2026-12-26", "2027-01-25", "2027-01-28T08:00:00.000Z")] });
    expect(paidToday(d, LATE)?.prevClosed).toBe(false);
    expect(apply(d, LATE).paydayLog).toEqual([...log26, { fromKey: k("2027-01"), day: 28 }]);
  });
});

describe("a month with no period of its own (day 0)", () => {
  it("becomes a normal month starting today, and the later change is dropped", () => {
    const now = at(new Date(2027, 0, 20, 12, 0)); // 20 Jan: the cycle from 26 Dec runs on to 4 Feb
    const d = data({ paydayLog: [...log26, { fromKey: k("2027-01"), day: 0 }, { fromKey: k("2027-02"), day: 5 }] });
    expect(paidToday(d, now)?.start).toBe("2027-01-20");
    const after = apply(d, now);
    expect(after.paydayLog).toEqual([...log26, { fromKey: k("2027-01"), day: 20 }]);
    expect(bounds(after, "2026-12")).toEqual(["2026-12-26", "2027-01-19"]);
    expect(bounds(after, "2027-01")).toEqual(["2027-01-20", "2027-02-19"]);
  });
});
