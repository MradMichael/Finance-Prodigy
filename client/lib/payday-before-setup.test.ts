// Setup writes payday entries whose cycles start the month before (owner, 2026-12-20: "Plan storage change", then
// "Fix 4, then storage"; docs/plans/payday-month-before.md, PR B). A move from the 1st to the 26th no longer leaves a
// 56-day cycle: Move payday ends this cycle on 25 Dec, and From this cycle starts it on 26 Nov. Plain entries stay
// wherever they already give cycles of 15 to 45 days.
// Perturbations (each turns a test here red): writing `before` where a plain entry fits; offering a start a month
// early; leaving the 56-day cycle; dropping the flag when moving within a flagged log; counting deleted entries.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  DEFAULT_DATA, changePaydayPatch, paydayThisCycle, paidToday, paidTodayPatch, paydayMoves, isoLocalDay,
  type LocalFinancials, type StoredTransaction,
} from "./localData";
import { asCycleKey, cycleBounds, currentCycleKey, type PaydayEntry } from "./period";

const k = (s: string) => asCycleKey(s);
const NOW = new Date(2026, 11, 19, 12);
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });
const row = (id: string, date: string, extra: Partial<StoredTransaction> = {}) =>
  ({ id, amount: 10, currency: "USD", bucket: "WANTS", description: id, date, createdAt: `${date}T12:00:00.000Z`, paymentMethod: "cash", ...extra }) as StoredTransaction;
const log1: PaydayEntry[] = [{ fromKey: k("1970-01"), day: 1 }];
const older = (extra: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 2000, cycleStartDay: 1, paydayLog: log1, transactions: [row("n", "2026-11-20"), row("a", "2026-11-27"), row("b", "2026-11-29"), row("c", "2026-12-03")], ...extra }) as LocalFinancials;
const range = (log: readonly PaydayEntry[], key: string) => {
  const b = cycleBounds(k(key), log);
  return [isoLocalDay(b.start), isoLocalDay(new Date(b.end.getTime() - 1))];
};

describe("an older account, the 1st to the 26th on 19 Dec", () => {
  it("Move payday ends this cycle on 25 Dec, not 25 Jan", () => {
    const log = changePaydayPatch(older(), 26, NOW).paydayLog!;
    expect(log).toEqual([...log1, { fromKey: k("2027-01"), day: 26, before: true }]);
    expect(range(log, "2026-12")).toEqual(["2026-12-01", "2026-12-25"]);
    expect(range(log, "2027-01")).toEqual(["2026-12-26", "2027-01-25"]);
    expect(currentCycleKey(NOW, log)).toBe("2026-12");
  });

  it("From this cycle is offered: 26 Nov - 25 Dec, and November ends 25 Nov", () => {
    expect(paydayThisCycle(older(), 26, NOW)).toEqual({ start: "2026-11-26", end: "2026-12-25", prevKey: k("2026-11"), prevClosed: false, before: true });
    const log = changePaydayPatch(older(), 26, NOW, { thisCycle: true }).paydayLog!;
    expect(log).toEqual([...log1, { fromKey: k("2026-12"), day: 26, before: true }]);
    expect(range(log, "2026-11")).toEqual(["2026-11-01", "2026-11-25"]);
    expect(range(log, "2026-12")).toEqual(["2026-11-26", "2026-12-25"]);
  });

  it("says how many entries already logged change cycle; deleted ones don't count", () => {
    const d = older({ transactions: [...older().transactions, row("x", "2026-11-28", { deletedAt: "2026-11-30T00:00:00.000Z" })] });
    const log = changePaydayPatch(d, 26, NOW, { thisCycle: true }).paydayLog!;
    expect(paydayMoves(d, log, k("2026-12"), k("2026-11"))).toEqual({ intoThis: 2, intoBefore: 0 });
  });

  it("with November closed, From this cycle is offered as closed and Move payday still ends this cycle on 25 Dec", () => {
    const d = older({ periodCloses: [{ id: "c1", cycleKey: k("2026-11"), closedAt: "2026-12-01T08:00:00.000Z" }] } as unknown as Partial<LocalFinancials>);
    expect(paydayThisCycle(d, 26, NOW)?.prevClosed).toBe(true);
    expect(changePaydayPatch(d, 26, NOW, { thisCycle: true }).paydayLog).toEqual([...log1, { fromKey: k("2027-01"), day: 26, before: true }]);
  });
});

describe("plain entries where they fit", () => {
  it("the 1st to the 10th on 5 Dec: Move payday stays plain (1 Dec - 9 Jan)", () => {
    const now = new Date(2026, 11, 5, 12);
    vi.setSystemTime(now);
    const log = changePaydayPatch(older(), 10, now).paydayLog!;
    expect(log).toEqual([...log1, { fromKey: k("2027-01"), day: 10 }]);
  });

  it("the owner's 27th to 26th on 15 Dec: From this cycle stays plain", () => {
    const now = new Date(2026, 11, 15, 12);
    vi.setSystemTime(now);
    const d = older({ cycleStartDay: 27, paydayLog: [{ fromKey: k("1970-01"), day: 27 }] });
    expect(paydayThisCycle(d, 26, now)).toEqual({ start: "2026-11-26", end: "2026-12-25", prevKey: k("2026-10"), prevClosed: false });
  });

  it("no start a month early: the 28th on 27 Nov with payday the 27th isn't offered from this cycle", () => {
    const now = new Date(2026, 10, 27, 12);
    vi.setSystemTime(now);
    const d = older({ cycleStartDay: 27, paydayLog: [{ fromKey: k("1970-01"), day: 27 }] });
    expect(paydayThisCycle(d, 28, now)).toBeNull();
  });
});

describe("within a flagged log ({2026-12, 26, before})", () => {
  const flagged: PaydayEntry[] = [...log1, { fromKey: k("2026-12"), day: 26, before: true }];
  const d = () => older({ cycleStartDay: 26, paydayLog: flagged });

  it("Move payday to the 5th on 19 Dec: this cycle runs on to 4 Jan", () => {
    const log = changePaydayPatch(d(), 5, NOW).paydayLog!;
    expect(range(log, "2026-12")).toEqual(["2026-11-26", "2027-01-04"]);
  });

  it("Move payday to the 25th keeps the flag: this cycle ends 24 Dec", () => {
    const log = changePaydayPatch(d(), 25, NOW).paydayLog!;
    expect(log.at(-1)).toEqual({ fromKey: k("2027-01"), day: 25, before: true });
    expect(range(log, "2026-12")).toEqual(["2026-11-26", "2026-12-24"]);
  });

  it("I got paid today on 15 Jan, one-off: a cycle 15 Jan - 25 Feb; the one before ends 14 Jan", () => {
    const now = new Date(2027, 0, 15, 12);
    vi.setSystemTime(now);
    expect(paidToday(d(), now)).toEqual({ key: k("2027-02"), start: "2027-01-15", end: "2027-02-14", prevKey: k("2027-01"), prevClosed: false });
    const log = paidTodayPatch(d(), now, { oneOff: true })!.paydayLog!;
    expect(range(log, "2027-01")).toEqual(["2026-12-26", "2027-01-14"]);
    expect(range(log, "2027-02")).toEqual(["2027-01-15", "2027-02-25"]);
    expect(range(log, "2027-03")).toEqual(["2027-02-26", "2027-03-25"]);
  });
});
