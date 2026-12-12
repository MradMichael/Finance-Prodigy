// Net worth breakdown (owner, 2026-12-12: "Can you do the where does the asset comes from?"): the Net worth card lists each
// item behind Assets and Liabilities, in its own currency with the rate used, and the list adds up exactly to the card.
// Perturbations (each turns a test here red): the totals summed apart from the items; an item rounded on its own (the list
// then misses the card by a dollar); a tracked balance below zero listed under assets; a currency with no rate priced at
// 89,500 or one for one; the list unsorted.
import { describe, it, expect, vi, afterEach } from "vitest";
import { DEFAULT_DATA, migrateFinancials, type LocalFinancials } from "./localData";
import { computeDashboard } from "./computeDashboard";
import { shownWholeDollars } from "./netWorthBreakdown";

const AT = "2026-12-01T09:00:00.000Z";
type Book = { live: number; log: { from: string; value: number }[] };

function account(over: Partial<LocalFinancials> = {}, rates: Record<string, Book> = {}): LocalFinancials {
  const d = migrateFinancials({
    ...JSON.parse(JSON.stringify(DEFAULT_DATA)),
    lbpRate: 89500,
    lbpRateLog: [{ from: "2026-01-01", value: 89500 }],
    ...over,
  });
  return { ...d, rates: { ...d.rates, ...rates } };
}

const asset = (id: string, name: string, value: number, currency: string) => ({ id, name, value, currency, createdAt: AT, updatedAt: AT });
const goal = (id: string, name: string, saved: number, currency: string) =>
  ({ id, name, emoji: "G", targetAmount: saved * 4, currentAmount: saved, openingAmount: saved, currency, targetDate: "2027-12-01", createdAt: AT, updatedAt: AT });

const FULL = () => account({
  emergencyFundOpeningBalance: 720,
  goals: [goal("g1", "Bike", 500, "USD"), goal("g2", "Seoul trip", 8_950_000, "LBP")],
  assets: [
    asset("a1", "Car", 1000, "USD"),
    asset("a2", "Gold", 89_500_000, "LBP"),
    asset("a3", "Dirhams", 734.5, "AED"),
    asset("a4", "Yen", 5000, "JPY"),
  ],
  trackedBalances: [
    { id: "b1", name: "Wallet", paymentMethod: "cash", currency: "USD", startingBalance: 300, startingDate: "2026-12-01" },
    { id: "b2", name: "Lira card", paymentMethod: "card", cardId: "c1", currency: "LBP", startingBalance: -8_950_000, startingDate: "2026-12-01" },
  ],
  debts: [{ id: "d1", name: "Loan", openingBalance: 5000, balance: 5000, apr: 10, minPayment: 200, currency: "USD", createdAt: AT, updatedAt: AT }],
} as unknown as Partial<LocalFinancials>, { AED: { live: 3.6725, log: [{ from: "2026-01-01", value: 3.6725 }] } });

afterEach(() => { vi.useRealTimers(); });
const now = () => vi.useFakeTimers({ now: new Date("2026-12-20T10:00:00.000Z") });

describe("net worth breakdown: each item behind the card's two figures", () => {
  it("lists the safety net, goals, assets and tracked balances under Assets, biggest first", () => {
    now();
    const x = computeDashboard(FULL());
    const items = x.netWorth.breakdown.assets;
    expect(items.map((i) => [i.kind, i.name, i.shown])).toEqual([
      ["asset", "Car", 1000],
      ["asset", "Gold", 1000],
      ["safetyNet", "Safety net", 720],
      ["goal", "Bike", 500],
      ["tracked", "Wallet", 300],
      ["asset", "Dirhams", 200],
      ["goal", "Seoul trip", 100],
      ["asset", "Yen", 0],
    ]);
    expect(x.netWorth.assets).toBe(3820);
    expect(items.reduce((s, i) => s + i.shown, 0)).toBe(x.netWorth.assets);
  });

  it("each item keeps its own currency and the rate used; USD has no rate", () => {
    now();
    const items = computeDashboard(FULL()).netWorth.breakdown.assets;
    const byName = (n: string) => items.find((i) => i.name === n)!;
    expect(byName("Gold")).toMatchObject({ native: 89_500_000, currency: "LBP", rate: 89500, noRate: false, usd: 1000 });
    expect(byName("Dirhams")).toMatchObject({ native: 734.5, currency: "AED", rate: 3.6725, noRate: false });
    expect(byName("Dirhams").usd).toBeCloseTo(200, 9);
    expect(byName("Car")).toMatchObject({ native: 1000, currency: "USD", rate: null, usd: 1000 });
    expect(byName("Seoul trip")).toMatchObject({ native: 8_950_000, currency: "LBP", rate: 89500, usd: 100 });
  });

  it("a currency with no rate set is listed but counted as $0, never priced at 89,500 or one for one", () => {
    now();
    const yen = computeDashboard(FULL()).netWorth.breakdown.assets.find((i) => i.name === "Yen")!;
    expect(yen).toMatchObject({ native: 5000, currency: "JPY", rate: null, noRate: true, usd: 0, shown: 0 });
  });

  it("lists debts and a tracked balance below zero under Liabilities, as the amount owed", () => {
    now();
    const x = computeDashboard(FULL());
    expect(x.netWorth.breakdown.liabilities.map((i) => [i.kind, i.name, i.native, i.currency, i.shown])).toEqual([
      ["debt", "Loan", 5000, "USD", 5000],
      ["tracked", "Lira card", 8_950_000, "LBP", 100],
    ]);
    expect(x.netWorth.liabilities).toBe(5100);
    expect(x.netWorth.total).toBe(3820 - 5100);
  });

  it("a tracked balance's figure is the one Balance Check shows", () => {
    now();
    const x = computeDashboard(FULL());
    const wallet = x.balanceChecks.find((b) => b.id === "b1")!;
    expect(x.netWorth.breakdown.assets.find((i) => i.id === "b1")!.native).toBe(wallet.nowNative);
  });

  it("leaves out items worth nothing (a goal with nothing saved, a paid-off debt)", () => {
    now();
    const x = computeDashboard(account({
      goals: [goal("g1", "Bike", 0, "USD")],
      debts: [{ id: "d1", name: "Paid", openingBalance: 0, balance: 0, apr: 10, minPayment: 0, currency: "USD", createdAt: AT, updatedAt: AT }],
    } as unknown as Partial<LocalFinancials>));
    expect(x.netWorth.breakdown.assets).toEqual([]);
    expect(x.netWorth.breakdown.liabilities).toEqual([]);
  });

  it("the whole-dollar list adds up exactly to the card's total, even when each item has cents", () => {
    now();
    const x = computeDashboard(account({
      assets: [asset("a1", "One", 10.4, "USD"), asset("a2", "Two", 10.4, "USD"), asset("a3", "Three", 10.4, "USD")],
    } as unknown as Partial<LocalFinancials>));
    expect(x.netWorth.assets).toBe(31);
    expect(x.netWorth.breakdown.assets.reduce((s, i) => s + i.shown, 0)).toBe(31);
  });
});

describe("shownWholeDollars", () => {
  it("adds up to the rounded total (each rounded on its own would give 0)", () => {
    expect(shownWholeDollars([0.4, 0.4, 0.4])).toEqual([1, 0, 0]);
  });
  it("gives the extra dollar to the biggest share of cents", () => {
    expect(shownWholeDollars([10.3, 20.6])).toEqual([10, 21]);
    expect(shownWholeDollars([10.5, 20.5])).toEqual([11, 20]); // a tie: the first item
  });
  it("leaves whole figures as they are", () => {
    expect(shownWholeDollars([1000, 720, 0])).toEqual([1000, 720, 0]);
  });
});
