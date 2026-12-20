// "I got paid today" can take the day the salary came, up to 14 days back (owner, 2026-12-20: "Build, one-off first";
// docs/plans/payday-gaps.md, fix 2). Logging on 19 Dec a salary that came on the 15th starts the cycle on the 15th.
// Perturbations (each turns a test here red): allowing a day more than 14 days back or after today; allowing the day
// the cycle in force already starts; writing today's day instead of the day picked; counting deleted entries as moved.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  DEFAULT_DATA, PAYDAY_LOG_FROM_START, paydayOf, paidToday, paidTodayPatch, paidTodayOneOff, paidDayRange, paidDayMoves,
  isoLocalDay, salaryDayFor, type LocalFinancials, type StoredTransaction,
} from "./localData";
import { asCycleKey, cycleBounds, currentCycleKey } from "./period";

afterEach(() => { vi.useRealTimers(); });
const at = (d: Date) => { vi.useFakeTimers({ now: d, toFake: ["Date"] }); return d; };
const k = (s: string) => asCycleKey(s);
const log26 = [{ fromKey: PAYDAY_LOG_FROM_START, day: 26 }];
const row = (id: string, date: string, extra: Partial<StoredTransaction> = {}) =>
  ({ id, amount: 10, currency: "USD", bucket: "WANTS", description: id, date, createdAt: `${date}T12:00:00.000Z`, paymentMethod: "cash", ...extra }) as StoredTransaction;
const data = (over: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 2000, cycleStartDay: 26, paydayLog: log26, transactions: [], ...over }) as LocalFinancials;
const bounds = (d: LocalFinancials, key: string) => {
  const b = cycleBounds(k(key), paydayOf(d));
  return [isoLocalDay(b.start), isoLocalDay(new Date(b.end.getTime() - 1))];
};

describe("paid on 15 Dec, logged on 19 Dec, payday the 26th", () => {
  it("the days on offer run from 14 days back, after the cycle in force starts, to today", () => {
    const now = at(new Date(2026, 11, 19, 12));
    expect(paidDayRange(data(), now)).toEqual({ min: "2026-12-05", max: "2026-12-19" });
  });

  it("the range starts the day after the cycle in force starts, when that is nearer", () => {
    const now = at(new Date(2026, 11, 2, 12));
    expect(paidDayRange(data(), now)).toEqual({ min: "2026-11-27", max: "2026-12-02" });
  });

  it("offers a cycle from the 15th", () => {
    const now = at(new Date(2026, 11, 19, 12));
    expect(paidToday(data(), now, "2026-12-15")).toEqual({ key: k("2026-12"), start: "2026-12-15", end: "2027-01-14", prevKey: k("2026-11"), prevClosed: false });
  });

  it("keep saves the 15th: the cycle before ends 14 Dec and this cycle is in force", () => {
    const now = at(new Date(2026, 11, 19, 12));
    const after = { ...data(), ...paidTodayPatch(data(), now, { day: "2026-12-15" })! } as LocalFinancials;
    expect(after.paydayLog).toEqual([...log26, { fromKey: k("2026-12"), day: 15 }]);
    expect(after.cycleStartDay).toBe(15);
    expect(bounds(after, "2026-11")).toEqual(["2026-11-26", "2026-12-14"]);
    expect(bounds(after, "2026-12")).toEqual(["2026-12-15", "2027-01-14"]);
    expect(currentCycleKey(now, paydayOf(after))).toBe("2026-12");
  });

  it("one-off from the 15th runs to 25 Jan and keeps the field at the 26th", () => {
    const now = at(new Date(2026, 11, 19, 12));
    expect(paidTodayOneOff(data(), now, "2026-12-15")).toEqual({ usual: 26, end: "2027-01-25" });
    const after = { ...data(), ...paidTodayPatch(data(), now, { day: "2026-12-15", oneOff: true })! } as LocalFinancials;
    expect(after.paydayLog).toEqual([...log26, { fromKey: k("2026-12"), day: 15 }, { fromKey: k("2027-01"), day: 26 }]);
    expect(after.cycleStartDay).toBe(26);
  });

  it("the salary is counted on the day picked", () => {
    const now = at(new Date(2026, 11, 19, 12));
    const after = { ...data({ salaryIntoBalanceId: "b1" }), ...paidTodayPatch(data({ salaryIntoBalanceId: "b1" }), now, { day: "2026-12-15", oneOff: true })! } as LocalFinancials;
    expect(salaryDayFor(after, k("2026-12"))).toBe("2026-12-15");
  });

  it("entries already logged from the 15th move into the new cycle; deleted ones don't count", () => {
    const now = at(new Date(2026, 11, 19, 12));
    const d = data({ transactions: [row("a", "2026-12-14"), row("b", "2026-12-15"), row("c", "2026-12-18"), row("x", "2026-12-16", { deletedAt: "2026-12-17T00:00:00.000Z" })] });
    expect(paidDayMoves(d, now, "2026-12-15")).toEqual({ intoThis: 2, intoBefore: 0 });
  });
});

describe("days not on offer", () => {
  it("more than 14 days back, after today, or the day the cycle in force starts", () => {
    const now = at(new Date(2026, 11, 19, 12));
    expect(paidToday(data(), now, "2026-12-04")).toBeNull();
    expect(paidToday(data(), now, "2026-12-20")).toBeNull();
    expect(paidTodayPatch(data(), now, { day: "2026-12-04" })).toBeNull();
    const early = at(new Date(2026, 11, 2, 12));
    expect(paidToday(data(), early, "2026-11-26")).toBeNull();
  });
});

describe("paid late, today: 28 Jan with the cycle from 26 Jan", () => {
  it("entries from 26 and 27 Jan move into the cycle before", () => {
    const now = at(new Date(2027, 0, 28, 12));
    const d = data({ transactions: [row("a", "2027-01-26"), row("b", "2027-01-27"), row("c", "2027-01-28")] });
    expect(paidDayMoves(d, now, "2027-01-28")).toEqual({ intoThis: 0, intoBefore: 2 });
  });
});
