// Setup can change the day the last cycle started (owner, 2026-12-20: "The cycle should be starting from 26 for the
// latest record because I was paid on 26"; 2026-12-21 "Plan it", then "Can you work on all"; docs/plans/payday-last-cycle.md).
// Perturbations (each turns a test here red): moving the cycle you're in; a day out of range saved; `before` missing
// for a day in the month before; the cycle you're in not pinned; a closed cycle moved; deleted entries counted.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { DEFAULT_DATA, lastCycleRange, lastCyclePatch, paydayMoves, salaryDayFor, isoLocalDay, type LocalFinancials, type StoredTransaction } from "./localData";
import { asCycleKey, cycleBounds, currentCycleKey, type PaydayEntry } from "./period";

const k = (s: string) => asCycleKey(s);
const NOW = new Date(2026, 11, 21, 12);
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });
const row = (id: string, date: string, extra: Partial<StoredTransaction> = {}) =>
  ({ id, amount: 10, currency: "USD", bucket: "WANTS", description: id, date, createdAt: `${date}T12:00:00.000Z`, paymentMethod: "cash", ...extra }) as StoredTransaction;
const range = (log: readonly PaydayEntry[], key: string) => {
  const b = cycleBounds(k(key), log);
  return [isoLocalDay(b.start), isoLocalDay(new Date(b.end.getTime() - 1))];
};
const ownerLog: PaydayEntry[] = [{ fromKey: k("1970-01"), day: 27 }, { fromKey: k("2026-12"), day: 18 }, { fromKey: k("2027-01"), day: 26 }];
const owner = (extra: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 1165, cycleStartDay: 26, paydayLog: ownerLog, salaryIntoBalanceId: "neo", ...extra }) as LocalFinancials;

describe("the owner's case on 21 Dec", () => {
  it("offers 13 Nov to 30 Nov for the last cycle, which starts 27 Nov", () => {
    expect(lastCycleRange(owner(), NOW)).toEqual({ key: k("2026-11"), prevKey: k("2026-10"), start: "2026-11-27", min: "2026-11-13", max: "2026-11-30", closedKey: null });
  });

  it("26 Nov: the last cycle runs 26 Nov - 17 Dec, the one before ends 25 Nov, this one doesn't move", () => {
    const log = lastCyclePatch(owner(), "2026-11-26", NOW)!.paydayLog!;
    expect(log).toEqual([ownerLog[0], { fromKey: k("2026-11"), day: 26 }, ownerLog[1], ownerLog[2]]);
    expect(range(log, "2026-10")).toEqual(["2026-10-27", "2026-11-25"]);
    expect(range(log, "2026-11")).toEqual(["2026-11-26", "2026-12-17"]);
    expect(range(log, "2026-12")).toEqual(["2026-12-18", "2027-01-25"]);
    expect(currentCycleKey(NOW, log)).toBe("2026-12");
  });

  it("the salary reaches its balance on the new first day", () => {
    const d = owner();
    expect(salaryDayFor({ ...d, ...lastCyclePatch(d, "2026-11-26", NOW) }, k("2026-11"))).toBe("2026-11-26");
  });

  it("counts entries that change cycle; deleted ones don't count", () => {
    const d = owner({ transactions: [row("a", "2026-11-26"), row("x", "2026-11-26", { deletedAt: "2026-11-30T00:00:00.000Z" }), row("b", "2026-11-27")] });
    const log = lastCyclePatch(d, "2026-11-26", NOW)!.paydayLog!;
    expect(paydayMoves(d, log, k("2026-11"), k("2026-10"))).toEqual({ intoThis: 1, intoBefore: 0 });
  });

  it("saves nothing outside the range or on the same day", () => {
    expect(lastCyclePatch(owner(), "2026-11-12", NOW)).toBeNull();
    expect(lastCyclePatch(owner(), "2026-12-01", NOW)).toBeNull();
    expect(lastCyclePatch(owner(), "2026-11-27", NOW)).toBeNull();
  });

  it("a closed last cycle, or a closed cycle before it, is offered as closed and saves nothing", () => {
    for (const key of ["2026-10", "2026-11"]) {
      const d = owner({ periodCloses: [{ id: "c", cycleKey: k(key), closedAt: "2026-12-19T08:00:00.000Z" }] } as unknown as Partial<LocalFinancials>);
      expect(lastCycleRange(d, NOW)?.closedKey).toBe(key);
      expect(lastCyclePatch(d, "2026-11-26", NOW)).toBeNull();
    }
  });
});

describe("other logs", () => {
  it("the 26th from the start: the cycle you're in gets its own entry and keeps 26 Nov - 25 Dec", () => {
    const d = { ...DEFAULT_DATA, income: 1000, cycleStartDay: 26, paydayLog: [{ fromKey: k("1970-01"), day: 26 }] } as LocalFinancials;
    const log = lastCyclePatch(d, "2026-10-24", NOW)!.paydayLog!;
    expect(log).toEqual([{ fromKey: k("1970-01"), day: 26 }, { fromKey: k("2026-10"), day: 24 }, { fromKey: k("2026-11"), day: 26 }]);
    expect(range(log, "2026-09")).toEqual(["2026-09-26", "2026-10-23"]);
    expect(range(log, "2026-10")).toEqual(["2026-10-24", "2026-11-25"]);
    expect(range(log, "2026-11")).toEqual(["2026-11-26", "2026-12-25"]);
  });

  it("a day in the month before the last cycle's key writes `before`", () => {
    const d = { ...DEFAULT_DATA, income: 1000, cycleStartDay: 1, paydayLog: [{ fromKey: k("1970-01"), day: 1 }] } as LocalFinancials;
    const log = lastCyclePatch(d, "2026-10-30", NOW)!.paydayLog!;
    expect(log).toEqual([{ fromKey: k("1970-01"), day: 1 }, { fromKey: k("2026-11"), day: 30, before: true }, { fromKey: k("2026-12"), day: 1 }]);
    expect(range(log, "2026-10")).toEqual(["2026-10-01", "2026-10-29"]);
    expect(range(log, "2026-11")).toEqual(["2026-10-30", "2026-11-30"]);
    expect(range(log, "2026-12")).toEqual(["2026-12-01", "2026-12-31"]);
  });

  it("both cycles keep at least 15 days", () => {
    const d = { ...DEFAULT_DATA, income: 1000, cycleStartDay: 1, paydayLog: [{ fromKey: k("1970-01"), day: 1 }] } as LocalFinancials;
    expect(lastCycleRange(d, NOW)).toMatchObject({ start: "2026-11-01", min: "2026-10-18", max: "2026-11-15" });
    expect(lastCyclePatch(d, "2026-10-17", NOW)).toBeNull();
    expect(lastCyclePatch(d, "2026-11-16", NOW)).toBeNull();
  });
});
