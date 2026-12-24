// Old-rate reminders for added currencies (owner, 24 Dec 2026: "Continue the improvement"; the currencies thread's
// "rate reminders" idea; plan docs/plans/rate-reminders.md). Home already warns when the lira rate hasn't been checked
// in 14 days. Each currency you added gets the same warning, with the same threshold and wording, and the same screen.
import { describe, it, expect, vi, afterEach } from "vitest";
import { DEFAULT_DATA, addCurrency, confirmCurrencyRate, setCurrencyRate, type LocalFinancials } from "./localData";
import { computeDashboard } from "./computeDashboard";

afterEach(() => { vi.useRealTimers(); });
const NOW = new Date(2026, 11, 24, 10);
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const base = { ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, lbpRateUpdatedAt: daysAgo(1).toISOString() } as LocalFinancials;
const alertsOf = (d: LocalFinancials) => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  return computeDashboard(d).alerts.filter((a) => a.id.startsWith("rate-stale"));
};

describe("an added currency's old rate", () => {
  it("warns on Home after 14 days, as the lira rate does", () => {
    const d = addCurrency(base, "EUR", 0.92, daysAgo(20));
    expect(alertsOf(d)).toEqual([{ id: "rate-stale-EUR", severity: "warning", message: "EUR rate hasn't been updated in 20 days", screen: "currency" }]);
  });

  it("says nothing at 13 days", () => {
    expect(alertsOf(addCurrency(base, "EUR", 0.92, daysAgo(13)))).toEqual([]);
  });

  it("a rate kept or changed today stops the warning", () => {
    const d = addCurrency(base, "EUR", 0.92, daysAgo(20));
    expect(alertsOf(confirmCurrencyRate(d, "EUR", NOW))).toEqual([]);
    expect(alertsOf(setCurrencyRate(d, "EUR", 0.93, NOW))).toEqual([]);
  });

  it("each old currency gets its own line, after the lira's", () => {
    const d = { ...addCurrency(addCurrency(base, "EUR", 0.92, daysAgo(20)), "AED", 3.67, daysAgo(30)), lbpRateUpdatedAt: daysAgo(15).toISOString() };
    expect(alertsOf(d).map((a) => a.id)).toEqual(["rate-stale", "rate-stale-EUR", "rate-stale-AED"]);
  });
});
