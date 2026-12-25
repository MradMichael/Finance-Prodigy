// Home's "(expected)" balances and Net worth, on the same screen, price a balance at the same rate: today's. Balance
// Check keeps each entry at its own day's rate (docs/plans/laptop-test-small-fixes.md, 3).
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import FinancialDashboard from "./FinancialDashboard";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction, type TrackedBalance } from "../lib/localData";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-15T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const pool = (id: string, name: string, o: Partial<TrackedBalance>): TrackedBalance =>
  ({ id, name, paymentMethod: "cash", startingBalance: 0, startingDate: "2026-12-01", currency: "USD", ...o }) as TrackedBalance;
/** The lira went from 89,500 to 100,000 a dollar on 10 December. */
const account = (trackedBalances: TrackedBalance[], transactions: StoredTransaction[] = []) =>
  ({
    ...DEFAULT_DATA, userName: "Quartz Nine", income: 2000, lbpRate: 100_000,
    lbpRateLog: [{ from: "2026-11-01", value: 89_500 }, { from: "2026-12-10", value: 100_000 }],
    trackedBalances, transactions,
  }) as LocalFinancials;
const show = (d: LocalFinancials) => {
  const data = computeDashboard(d);
  render(<FinancialDashboard data={data} financials={d} />);
  return data;
};
const expectedOf = (name: string) =>
  screen.getByText((_, el) => el?.tagName === "SPAN" && (el.textContent ?? "").startsWith(`${name} (expected): `)).textContent!.replace(`${name} (expected): `, "");

it("after a rate change, a lira balance reads what Net worth counts for it", () => {
  const data = show(account([pool("w", "Cash LBP", { startingBalance: 9_000_000, currency: "LBP" })]));
  expect(data.netWorth.breakdown.assets.find((i) => i.id === "w")!.shown).toBe(90);
  expect(expectedOf("Cash LBP")).toBe("$90");
});

it("Balance Check's own figure still uses each entry's own day's rate", () => {
  const data = show(account([pool("w", "Cash LBP", { startingBalance: 9_000_000, currency: "LBP" })]));
  expect(data.balanceChecks[0].expected).toBe(100.56);
});

it("a dollar balance reads as before", () => {
  const spent = { id: "a", amount: 120, currency: "USD", bucket: "NEEDS", description: "a", date: "2026-12-05", paymentMethod: "cash" } as StoredTransaction;
  show(account([pool("w", "Cash", { startingBalance: 500 })], [spent]));
  expect(expectedOf("Cash")).toBe("$380");
});

it("a card below zero reads as owed, cash below zero and an empty balance as they are", () => {
  show(account([
    pool("card", "Visa", { paymentMethod: "card", cardId: "visa", startingBalance: -50 }),
    pool("w", "Cash LBP", { startingBalance: -1_000_000, currency: "LBP" }),
    pool("o", "Drawer", { paymentMethod: "other", startingBalance: 0 }),
  ]));
  expect(expectedOf("Visa")).toBe("-$50");
  expect(expectedOf("Cash LBP")).toBe("-$10");
  expect(expectedOf("Drawer")).toBe("$0");
});
