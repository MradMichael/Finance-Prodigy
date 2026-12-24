// Dollar share alert (owner, 24 Dec 2026: "Continue the improvement"; the currencies thread's "alert when your dollar
// share drops" idea; plan docs/plans/dollar-share.md). Home warns when less than half of what you own is in dollars,
// since what you hold in lira loses value whenever the rate goes up.
import { describe, it, expect, vi, afterEach } from "vitest";
import { DEFAULT_DATA, migrateFinancials, type LocalFinancials } from "./localData";
import { computeDashboard } from "./computeDashboard";

afterEach(() => { vi.useRealTimers(); });
const AT = "2026-11-01T09:00:00.000Z";
const asset = (id: string, value: number, currency: string) => ({ id, name: id, value, currency, createdAt: AT, updatedAt: AT });
const alertOf = (assets: ReturnType<typeof asset>[]) => {
  vi.useFakeTimers({ now: new Date(2026, 11, 20, 10), toFake: ["Date"] });
  const d = migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 2000, lbpRate: 89_500, lbpRateLog: [{ from: "2026-01-01", value: 89_500 }], assets }) as LocalFinancials;
  return computeDashboard(d).alerts.find((a) => a.id === "dollar-share");
};

describe("the dollar share alert", () => {
  it("warns when less than half of what you own is in dollars", () => {
    expect(alertOf([asset("Car", 400, "USD"), asset("Gold", 53_700_000, "LBP")])).toEqual(
      { id: "dollar-share", severity: "warning", message: "Only 40% of what you own is in dollars", screen: "currency" });
  });

  it("says nothing at half or more", () => {
    expect(alertOf([asset("Car", 500, "USD"), asset("Gold", 44_750_000, "LBP")])).toBeUndefined();
  });

  it("says nothing when everything is in dollars, or there's nothing", () => {
    expect(alertOf([asset("Car", 500, "USD")])).toBeUndefined();
    expect(alertOf([])).toBeUndefined();
  });
});
