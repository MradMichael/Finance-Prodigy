// Two cash balances (owner, 20 Dec 2026; plan docs/plans/cash-double-count.md): when two or more tracked balances share a
// payment method, an entry moves only one of them: the one in the entry's own currency, else the dollar one, else the
// first added. A payment method tracked by one balance takes every entry, as before.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard, trackedBalanceExpected } from "./computeDashboard";
import { DEFAULT_DATA, movesTrackedBalance, type LocalFinancials, type StoredTransaction, type TrackedBalance } from "./localData";
import { walletEntriesLeftOut } from "./missingEntries";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 20, 12, 0)); });
afterEach(() => { vi.useRealTimers(); });

const RATE = 89_500;
const cash = (extra: Partial<TrackedBalance> = {}): TrackedBalance =>
  ({ id: "tb-usd", name: "Cash", paymentMethod: "cash", startingBalance: 500, startingDate: "2026-12-01", currency: "USD", ...extra });
const cashLbp = (extra: Partial<TrackedBalance> = {}): TrackedBalance =>
  ({ id: "tb-lbp", name: "Cash LBP", paymentMethod: "cash", startingBalance: 8_950_000, startingDate: "2026-12-01", currency: "LBP", ...extra });
const entry = (id: string, amount: number, currency: string, extra: Partial<StoredTransaction> = {}): StoredTransaction =>
  ({ id, amount, currency, bucket: "WANTS", description: "Lunch", date: "2026-12-05", paymentMethod: "cash", createdAt: "2026-12-05T10:00:00.000Z", ...extra }) as StoredTransaction;

const data = (trackedBalances: TrackedBalance[], transactions: StoredTransaction[]): LocalFinancials =>
  ({ ...DEFAULT_DATA, income: 1000, lbpRate: RATE, lbpRateLog: [{ from: "2026-01-01", value: RATE }], trackedBalances, transactions }) as LocalFinancials;
const nowOf = (d: LocalFinancials, id: string) => computeDashboard(d).balanceChecks.find((b) => b.id === id)!.nowNative;

describe("movesTrackedBalance with two cash balances", () => {
  const both = [cash(), cashLbp()];

  it("a dollar entry moves Cash and not Cash LBP", () => {
    const t = entry("t1", 10, "USD");
    expect(movesTrackedBalance(t, both[0], both)).toBe(true);
    expect(movesTrackedBalance(t, both[1], both)).toBe(false);
  });

  it("a lira entry moves Cash LBP and not Cash", () => {
    const t = entry("t2", 895_000, "LBP");
    expect(movesTrackedBalance(t, both[0], both)).toBe(false);
    expect(movesTrackedBalance(t, both[1], both)).toBe(true);
  });

  it("a euro entry, which neither holds, moves the dollar balance", () => {
    const t = entry("t3", 20, "EUR");
    expect(movesTrackedBalance(t, both[0], both)).toBe(true);
    expect(movesTrackedBalance(t, both[1], both)).toBe(false);
  });

  it("with no dollar balance among them, a third currency moves the first one added", () => {
    const eurCash = cash({ id: "tb-eur", name: "Cash EUR", currency: "EUR" as TrackedBalance["currency"] });
    const list = [cashLbp(), eurCash];
    const t = entry("t4", 5, "GBP");
    expect(movesTrackedBalance(t, list[0], list)).toBe(true);
    expect(movesTrackedBalance(t, list[1], list)).toBe(false);
  });

  it("a payment method with one balance takes entries in any currency, as before", () => {
    const only = [cash()];
    expect(movesTrackedBalance(entry("t5", 10, "USD"), only[0], only)).toBe(true);
    expect(movesTrackedBalance(entry("t6", 895_000, "LBP"), only[0], only)).toBe(true);
  });

  it("two cards still each take only their own card's entries", () => {
    const a = cash({ id: "c-a", paymentMethod: "card", cardId: "A" });
    const b = cash({ id: "c-b", paymentMethod: "card", cardId: "B" });
    const t = entry("t7", 10, "USD", { paymentMethod: "card", cardId: "B" });
    expect(movesTrackedBalance(t, a, [a, b])).toBe(false);
    expect(movesTrackedBalance(t, b, [a, b])).toBe(true);
  });

  it("an entry from before its own balance's start moves nothing, not the other balance", () => {
    const late = [cash(), cashLbp({ startingDate: "2026-12-10" })];
    const t = entry("t8", 895_000, "LBP", { date: "2026-12-05" });
    expect(movesTrackedBalance(t, late[0], late)).toBe(false);
    expect(movesTrackedBalance(t, late[1], late)).toBe(false);
  });
});

describe("the figures every screen reads", () => {
  const d = data([cash(), cashLbp()], [entry("t1", 10, "USD"), entry("t2", 895_000, "LBP")]);

  it("Cash loses only the $10 and Cash LBP only the L£895,000", () => {
    expect(nowOf(d, "tb-usd")).toBe(490);
    expect(nowOf(d, "tb-lbp")).toBe(8_055_000);
  });

  it("net worth counts each once: $500 + $100 start, less $10 and $10", () => {
    expect(computeDashboard(d).netWorth.total).toBe(580);
  });

  it("Balance Check's expected figure agrees", () => {
    expect(trackedBalanceExpected(cash(), d)).toBe(490);
  });

  it("an entry with no amount is named under its own balance only", () => {
    const left = data([cash(), cashLbp()], [entry("t9", Number.NaN, "LBP", { description: "Taxi" })]);
    expect(walletEntriesLeftOut(cash(), left)).toEqual([]);
    expect(walletEntriesLeftOut(cashLbp(), left)).toEqual(["Taxi (05/12/2026)"]);
  });
});
