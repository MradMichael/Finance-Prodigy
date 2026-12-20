// A new account starts on payday 1. Moving payday to the 26th on 14 Dec waited for the next 26th that starts a new
// period, so this period ran from 1 Dec to 25 Jan: 56 days (46 for the 5th to the 20th). When nothing is logged
// before this period, the new payday now applies at once: this period runs 26 Nov to 25 Dec. With anything logged
// before it, or a close, the change waits as before, so no past period's dates move.
import { it, expect } from "vitest";
import { changePaydayPatch, paydayAtOnce, paydayThisCycle, DEFAULT_DATA, isoLocalDay, type LocalFinancials, type StoredTransaction } from "./localData";
import { currentCycleKey, cycleBounds, type PaydayEntry } from "./period";

const NOW = new Date(2026, 11, 14, 12);
const row = (id: string, date: string, extra: Partial<StoredTransaction> = {}) =>
  ({ id, amount: 10, currency: "USD", bucket: "WANTS", description: id, date, createdAt: `${date}T12:00:00.000Z`, paymentMethod: "cash", ...extra }) as StoredTransaction;
const acct = (cycleStartDay: number, transactions: StoredTransaction[] = [], extra: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, userName: "T", income: 1000, cycleStartDay, transactions, ...extra }) as LocalFinancials;
const period = (log: readonly PaydayEntry[]) => {
  const b = cycleBounds(currentCycleKey(NOW, log), log);
  return `${isoLocalDay(b.start)} to ${isoLocalDay(new Date(b.end.getTime() - 1))}`;
};
const after = (d: LocalFinancials, day: number) => changePaydayPatch(d, day, NOW).paydayLog!;

it("a new account: payday 1 to 26 on 14 Dec applies at once, 26 Nov to 25 Dec", () => {
  const d = acct(1, [row("a", "2026-12-03"), row("b", "2026-12-10")]);
  expect(paydayAtOnce(d, 26, NOW)).toEqual({ start: "2026-11-26", end: "2026-12-25" });
  expect(period(after(d, 26))).toBe("2026-11-26 to 2026-12-25");
  const next = cycleBounds(currentCycleKey(new Date(2026, 11, 27), after(d, 26)), after(d, 26));
  expect(isoLocalDay(next.start)).toBe("2026-12-26");
});

it("the 5th to the 20th on 14 Dec: 20 Nov to 19 Dec", () => {
  expect(period(after(acct(5, [row("a", "2026-12-06")]), 20))).toBe("2026-11-20 to 2026-12-19");
});

it("a deleted entry before this period doesn't count as logged", () => {
  const d = acct(1, [row("old", "2026-11-20", { deletedAt: "2026-12-01T00:00:00.000Z" }), row("a", "2026-12-03")]);
  expect(period(after(d, 26))).toBe("2026-11-26 to 2026-12-25");
});

it("anything logged before this period: the change waits, and this period ends the day before the new payday", () => {
  // The month-before payday (2026-12-20, PR B) ends it on 25 Dec, not 25 Jan.
  const d = acct(1, [row("old", "2026-11-20"), row("a", "2026-12-03")]);
  expect(paydayAtOnce(d, 26, NOW)).toBeNull();
  expect(period(after(d, 26))).toBe("2026-12-01 to 2026-12-25");
});

it("a closed period: the change waits as before", () => {
  const d = acct(1, [row("a", "2026-12-03")], { periodCloses: [{ cycleKey: "2026-11", closedAt: "2026-12-01T08:00:00.000Z" }] } as Partial<LocalFinancials>);
  expect(paydayAtOnce(d, 26, NOW)).toBeNull();
});

it("a payday already passed this month still goes through From this cycle, not at once", () => {
  const d = acct(1, [row("a", "2026-12-03")]);
  expect(paydayAtOnce(d, 10, NOW)).toBeNull();
  expect(paydayThisCycle(d, 10, NOW)).not.toBeNull();
});

it("the day already in force changes nothing", () => {
  expect(paydayAtOnce(acct(26), 26, NOW)).toBeNull();
});
