// Phase 9-N, phase 6 (plan "ESSA beyond two currencies": "Period close and Balance Check count each account in its own
// currency"; owner, 12 Dec: keep going through the phases). Red first against the phase 5 branch.
// Perturbations (each turns a test here red): the close counts a euro at today's rate, not the closing period's last
// day; rateAtCloseFor gives the lira rate for a euro; a close record keeps no euro rate, or stamps one on a dollar or
// lira account.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { DEFAULT_DATA, migrateFinancials, addCurrency, setCurrencyRate, paydayOf, rateAtCloseFor, toUSDAtClose, buildPeriodClose, type Currency, type LocalFinancials, type TrackedBalance } from "./localData";
import { cycleKeyForISO } from "./period";

const NOW = new Date(2026, 11, 12, 10);
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); });

const base = () => migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 3000, lbpRate: 89_500, cycleStartDay: 1 }) as LocalFinancials;
// Euros at 0.90 from the start, 0.92 from 15 Nov, 0.95 from 5 Dec.
const withEur = () => setCurrencyRate(setCurrencyRate(addCurrency(base(), "EUR", 0.9, new Date(2026, 9, 1, 9)), "EUR", 0.92, new Date(2026, 10, 15, 9)), "EUR", 0.95, new Date(2026, 11, 5, 9));
const NOV = (d: LocalFinancials) => cycleKeyForISO("2026-11-10", paydayOf(d));
const tb = (id: string, currency: string): TrackedBalance => ({ id, name: id, paymentMethod: "cash", currency: currency as Currency, startingBalance: 100, startingDate: "2026-11-01" });

describe("the rate a close counts each currency at", () => {
  it("dollars 1, lira the close's own lira rate", () => {
    const d = withEur();
    expect(rateAtCloseFor(d, "USD", NOV(d), 90_000)).toBe(1);
    expect(rateAtCloseFor(d, undefined, NOV(d), 90_000)).toBe(1);
    expect(rateAtCloseFor(d, "LBP", NOV(d), 90_000)).toBe(90_000);
  });
  it("euros: the closing period's last-day rate, even when it changed mid-period and again since", () => {
    const d = withEur();
    expect(rateAtCloseFor(d, "EUR", NOV(d), 89_500)).toBe(0.92);
  });
  it("a currency with no rate: null", () => {
    expect(rateAtCloseFor(base(), "EUR", NOV(base()), 89_500)).toBeNull();
  });
  it("toUSDAtClose divides by exactly that rate", () => {
    const d = withEur();
    expect(toUSDAtClose(d, 92, "EUR", NOV(d), 89_500)).toBeCloseTo(100, 10);
    expect(toUSDAtClose(d, 895_000, "LBP", NOV(d), 89_500)).toBeCloseTo(10, 10);
  });
});

describe("the close record", () => {
  const close = (currency: string, rateAtClose: number | null) => {
    const d = withEur();
    return buildPeriodClose({ cycleKey: NOV(d), startDay: paydayOf(d), closedAt: NOW, lbpRate: 89_500, accounts: [{ tb: tb("a", currency), actual: 92, actualUSD: 100, expectedAtClose: 100, rateAtClose }] }).accounts[0];
  };
  it("a euro account keeps the euro rate it was counted at, beside the lira rate", () => {
    expect(close("EUR", 0.92)).toMatchObject({ currency: "EUR", rateAtClose: 0.92, lbpRateAtClose: 89_500, actual: 92, actualUSD: 100 });
  });
  it("dollar and lira accounts carry no rateAtClose; nor does a currency that had none", () => {
    expect("rateAtClose" in close("USD", 1)).toBe(false);
    expect("rateAtClose" in close("LBP", 89_500)).toBe(false);
    expect("rateAtClose" in close("EUR", null)).toBe(false);
  });
});
