// Currencies phase 7b: rate history by month and the stress-test arithmetic for a third currency. Red first against stubs.
import { describe, it, expect } from "vitest";
import { monthlyRates, worthAt, stressStep, rateChangePct } from "./rateTrend";
import { CURRENCY_FROM_START, type RateBook } from "./currencyBook";

const book = (log: RateBook["log"]): RateBook => ({ live: log[log.length - 1].value, log });

describe("monthlyRates", () => {
  it("one line per month, the last rate in effect that month, newest first", () => {
    const b = book([
      { from: CURRENCY_FROM_START, value: 0.92, at: "2026-10-05T08:00:00.000Z" },
      { from: "2026-11-10", value: 0.95 },
      { from: "2026-11-25", value: 0.97 },
      { from: "2026-12-03", value: 0.94 },
    ]);
    expect(monthlyRates(b, "2026-10-05")).toEqual([
      { ym: "2026-12", value: 0.94 },
      { ym: "2026-11", value: 0.97 },
      { ym: "2026-10", value: 0.92 },
    ]);
  });
  it("the first rate, which covers the days before it, is shown in the month the currency was added, not 1970", () => {
    expect(monthlyRates(book([{ from: CURRENCY_FROM_START, value: 3.6725 }]), "2026-12-21")).toEqual([{ ym: "2026-12", value: 3.6725 }]);
  });
  it("no book: no lines", () => {
    expect(monthlyRates(undefined, "2026-12-21")).toEqual([]);
  });
});

describe("the stress test", () => {
  it("€920 at 0.92 is $1,000; at twice the rate it is half that", () => {
    expect(worthAt(920, 0.92)).toBeCloseTo(1000, 6);
    expect(worthAt(920, 1.84)).toBeCloseTo(500, 6);
  });
  it("no usable rate: worth nothing, never divided by zero", () => {
    expect(worthAt(920, 0)).toBe(0);
  });
  it("the slider's step is about a hundredth of the rate", () => {
    expect(stressStep(0.92)).toBe(0.009);
    expect(stressStep(3.6725)).toBe(0.04);
    expect(stressStep(42_000)).toBe(400);
  });
});

describe("direction", () => {
  it("more units per dollar is a weakening (positive); fewer is a strengthening (negative)", () => {
    expect(rateChangePct(0.92, 1.1)).toBeCloseTo(19.565, 2);
    expect(rateChangePct(0.97, 0.94)).toBeCloseTo(-3.093, 2);
  });
  it("no earlier rate: no change", () => {
    expect(rateChangePct(0, 0.94)).toBeNull();
  });
});
