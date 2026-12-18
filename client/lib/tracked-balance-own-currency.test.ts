// A tracked balance kept in lira (or another currency) added up in dollars, each row at its own day's rate, and the
// total was turned back into lira at the start day's rate. When the rate moved between the start and a row, the lira
// figure drifted: L£9,000,000 on 1 Dec at 89,500, then L£900,000 spent on 10 Dec at 90,000, read L£8,105,000. It now
// adds up in the balance's own currency: a row in that currency counts as it is, and only a row in another currency
// is converted, at its own day's rate.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard, trackedBalanceNowOf } from "./computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction, type TrackedBalance } from "./localData";

const WALLET: TrackedBalance = { id: "w", name: "Wallet LBP", paymentMethod: "cash", startingBalance: 9_000_000, startingDate: "2026-12-01", currency: "LBP" } as TrackedBalance;
const spend = (id: string, amount: number, currency: "USD" | "LBP", date: string) =>
  ({ id, amount, currency, bucket: "WANTS", category: "dining", description: id, date, createdAt: `${date}T12:00:00.000Z`, paymentMethod: "cash", type: "EXPENSE", ...(currency === "LBP" ? { lbpRateAtEntry: 90_000 } : {}) }) as StoredTransaction;
const data = (transactions: StoredTransaction[]) => ({
  ...DEFAULT_DATA, userName: "T", income: 1000, lbpRate: 90_000,
  lbpRateLog: [{ from: "2026-11-01", value: 89_500 }, { from: "2026-12-10", value: 90_000 }],
  trackedBalances: [WALLET], transactions,
}) as LocalFinancials;

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 15, 12)); });
afterEach(() => { vi.useRealTimers(); });

it("a lira spend comes off a lira balance as it is, whatever the rate did", () => {
  const d = data([spend("a", 900_000, "LBP", "2026-12-10")]);
  expect(trackedBalanceNowOf(WALLET, d)).toEqual({ native: 8_100_000, usdToday: 90 });
  expect(computeDashboard(d).balanceChecks.find((b) => b.id === "w")!.nowNative).toBe(8_100_000);
});

it("a dollar spend from the lira wallet comes off at its own day's rate", () => {
  const d = data([spend("a", 900_000, "LBP", "2026-12-10"), spend("b", 10, "USD", "2026-12-12")]);
  expect(trackedBalanceNowOf(WALLET, d).native).toBe(7_200_000);
});

it("with no rate change, the figure is as before", () => {
  const d = { ...data([spend("a", 895_000, "LBP", "2026-12-05")]), lbpRate: 89_500, lbpRateLog: [{ from: "2026-11-01", value: 89_500 }] } as LocalFinancials;
  const now = trackedBalanceNowOf(WALLET, d);
  expect(now.native).toBe(8_105_000);
  expect(now.usdToday).toBeCloseTo(8_105_000 / 89_500, 6);
});
