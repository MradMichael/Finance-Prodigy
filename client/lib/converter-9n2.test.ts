// Phase 9-N, phase 2 (plan "ESSA beyond two currencies", owner: "Build phases 1 to 3"): one converter for any currency.
// Every rate is units of that currency per 1 USD; every conversion goes through USD; money that moved reads its own
// day's rate, a balance held now reads the live rate; a currency with no rate on a day is left out (null, or 0 in a
// total), never priced at LBP's 89,500. LBP keeps reading its four legacy fields exactly as before.
// Perturbations (each turns a test here red): the core multiplies where it should divide (rate direction); a missing
// rate falls back to DEFAULT_LBP_RATE; makeToUSDOn reads a currency's live rate instead of its day's; LBP read from
// rates.LBP instead of the legacy fields; convertOn skips USD and divides by the target's rate.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  DEFAULT_DATA, migrateFinancials, rateOn, lbpRateOf, makeToUSDOn, makeToUSDLive, makeToUSDForMonth,
  rateOnFor, liveRateFor, toUSDOn, fromUSDOn, convertOn, missingRateCodes,
  type Currency, type LocalFinancials, type StoredTransaction,
} from "./localData";
import { computeDashboard, trackedBalanceNow } from "./computeDashboard";
import { asCycleKey } from "./period";

type Book = { live: number; log: { from: string; value: number }[] };
const book = (live: number, log: [string, number][]): Book => ({ live, log: log.map(([from, value]) => ({ from, value })) });

function data(over: Partial<LocalFinancials> = {}, rates: Record<string, Book> = {}): LocalFinancials {
  const d = migrateFinancials({
    ...JSON.parse(JSON.stringify(DEFAULT_DATA)),
    lbpRate: 89500,
    lbpRateLog: [{ from: "2026-01-01", value: 89500 }],
    ...over,
  });
  return { ...d, rates: { ...d.rates, ...rates } };
}
const withAedEur = (over: Partial<LocalFinancials> = {}) => data(over, {
  AED: book(3.5, [["2026-01-01", 3.6725], ["2026-12-06", 3.5]]),
  EUR: book(0.92, [["2026-01-01", 0.92]]),
});

function tx(id: string, date: string, amount: number, currency: string): StoredTransaction {
  return {
    id, amount, currency: currency as Currency, bucket: "WANTS", category: "dining", description: id, date,
    createdAt: `${date}T08:00:00.000Z`, paymentMethod: "cash", type: "EXPENSE",
  } as StoredTransaction;
}

describe("9-N phase 2: the plan's rate examples, units per 1 USD", () => {
  const d = withAedEur();
  it("L£8,950,000 at 89,500 is $100", () => expect(toUSDOn(d, 8_950_000, "LBP", "2026-11-01")).toBe(100));
  it("AED 367.25 at 3.6725 is $100", () => expect(toUSDOn(d, 367.25, "AED", "2026-11-01")).toBeCloseTo(100, 10));
  it("€92 at 0.92 is $100: a rate below 1 makes the dollar figure bigger, not smaller", () => {
    expect(toUSDOn(d, 92, "EUR", "2026-11-01")).toBeCloseTo(100, 10);
    expect(fromUSDOn(d, 100, "EUR", "2026-11-01")).toBeCloseTo(92, 10);
  });
  it("€100 in lira goes through USD: 100 ÷ 0.92 × 89,500 = L£9,728,261", () => {
    expect(Math.round(convertOn(d, 100, "EUR", "LBP", "2026-11-01")!)).toBe(9_728_261);
    expect(convertOn(d, 9_728_260.869565217, "LBP", "EUR", "2026-11-01")).toBeCloseTo(100, 6);
  });
  it("USD is the base: rate 1, and an amount converts to itself", () => {
    expect(rateOnFor(d, "USD", "2026-11-01")).toBe(1);
    expect(convertOn(d, 42, "USD", "USD", "2026-11-01")).toBe(42);
    expect(convertOn(d, 42, "AED", "AED", "2026-11-01")).toBe(42);
  });
});

describe("9-N phase 2: each currency at its own day's rate", () => {
  afterEach(() => { vi.useRealTimers(); });
  it("USD, LBP, AED and EUR rows in one month each count at their own day's rate", () => {
    vi.useFakeTimers({ now: new Date("2026-12-20T10:00:00.000Z") });
    const d = withAedEur({
      income: 3000,
      transactions: [
        tx("usd", "2026-12-02", 10, "USD"),            // $10
        tx("lbp", "2026-12-03", 1_790_000, "LBP"),     // ÷ 89,500 = $20
        tx("aed1", "2026-12-04", 367.25, "AED"),       // ÷ 3.6725 = $100
        tx("aed2", "2026-12-07", 35, "AED"),           // ÷ 3.5 (the rate from 6 Dec) = $10
        tx("eur", "2026-12-05", 92, "EUR"),            // ÷ 0.92 = $100
      ],
    });
    expect(computeDashboard(d).month.wantsSpend).toBeCloseTo(240, 9);
  });
  it("a rate edit moves only rows on or after its day", () => {
    const d = withAedEur();
    const on = makeToUSDOn(d);
    expect(on(35, "AED", "2026-12-05")).toBeCloseTo(35 / 3.6725, 12);
    expect(on(35, "AED", "2026-12-06")).toBeCloseTo(10, 12);
  });
  it("a balance held now reads the live rate", () => {
    const live = makeToUSDLive(withAedEur());
    expect(live(35, "AED")).toBeCloseTo(10, 12);
    expect(live(92, "EUR")).toBeCloseTo(100, 12);
    expect(liveRateFor(withAedEur(), "AED")).toBe(3.5);
  });
  it("a month's rate for a new currency is the rate in effect at the end of that period", () => {
    const toMonth = makeToUSDForMonth(withAedEur());
    expect(toMonth(367.25, "AED", asCycleKey("2026-11"))).toBeCloseTo(100, 10); // November ended before the 6 Dec edit
    expect(toMonth(35, "AED", asCycleKey("2026-12"))).toBeCloseTo(10, 10);
  });
});

describe("9-N phase 2: a missing rate is left out, never priced at 89,500", () => {
  afterEach(() => { vi.useRealTimers(); });
  it("a currency with no rate converts to nothing, and is named", () => {
    const d = data();
    expect(toUSDOn(d, 92, "EUR", "2026-12-05")).toBeNull();
    expect(convertOn(d, 92, "EUR", "LBP", "2026-12-05")).toBeNull();
    expect(convertOn(d, 92, "LBP", "EUR", "2026-12-05")).toBeNull();
    expect(makeToUSDOn(d)(92, "EUR", "2026-12-05")).toBe(0);
    expect(makeToUSDLive(d)(92, "EUR")).toBe(0);
    expect(missingRateCodes(d, ["USD", "LBP", "EUR", "EUR"], "2026-12-05")).toEqual(["EUR"]);
  });
  it("before a currency's first dated rate it has none (only LBP keeps its older per-period fallback)", () => {
    const d = data({}, { CHF: book(0.8, [["2026-12-10", 0.8]]) });
    expect(rateOnFor(d, "CHF", "2026-12-09")).toBeNull();
    expect(rateOnFor(d, "CHF", "2026-12-10")).toBe(0.8);
    expect(missingRateCodes(d, ["CHF"], "2026-12-09")).toEqual(["CHF"]);
  });
  it("a zero, negative or broken rate counts as missing", () => {
    const d = data({}, { AED: book(0, [["2026-01-01", 0]]), SAR: book(-3, [["2026-01-01", -3.75]]), QAR: book(NaN, [["2026-01-01", NaN]]) });
    for (const c of ["AED", "SAR", "QAR"]) {
      expect(rateOnFor(d, c, "2026-12-01")).toBeNull();
      expect(liveRateFor(d, c)).toBeNull();
    }
  });
  it("a row in a currency with no rate stays out of the month's spending", () => {
    vi.useFakeTimers({ now: new Date("2026-12-20T10:00:00.000Z") });
    const d = data({ income: 3000, transactions: [tx("usd", "2026-12-02", 10, "USD"), tx("eur", "2026-12-05", 92, "EUR")] });
    expect(computeDashboard(d).month.wantsSpend).toBe(10);
  });
});

describe("9-N phase 2: LBP reads exactly what it read before", () => {
  const d = data({
    cycleStartDay: 27,
    lbpRate: 89900,
    lbpRateHistory: [{ ym: asCycleKey("2026-08"), value: 89400 }],
    lbpRateLog: [{ from: "2026-10-27", value: 89600 }, { from: "2026-12-05", value: 89900 }],
  });
  it("the day's rate is rateOn's, on every day, the per-period fallback before the log included", () => {
    for (const day of ["2026-08-30", "2026-10-26", "2026-10-27", "2026-12-04", "2026-12-05", "2027-01-15"]) {
      expect(rateOnFor(d, "LBP", day)).toBe(rateOn(d, day));
    }
    expect(liveRateFor(d, "LBP")).toBe(lbpRateOf(d));
  });
  it("the four LBP fields stay the source: a different rates.LBP changes nothing", () => {
    const tampered = { ...d, rates: { LBP: { live: 1, log: [{ from: "2000-01-01", value: 1 }], history: [] } } };
    expect(rateOnFor(tampered, "LBP", "2026-12-06")).toBe(89900);
    expect(makeToUSDOn(tampered)(1_798_000, "LBP", "2026-12-06")).toBe(20);
    expect(makeToUSDLive(tampered)(1_798_000, "LBP")).toBe(20);
  });
});

describe("9-N phase 2: a tracked balance in another currency", () => {
  it("shows in its own currency, with its own decimals, and in dollars at today's rate", () => {
    const d = withAedEur();
    const tb = { currency: "AED" as Currency, startingDate: "2026-12-01", actualBalanceDate: undefined };
    // Formula audit fix 5: the figure comes in the balance's own currency (it adds up there). AED 367.254 keeps AED's
    // two decimals, 367.25; today it is worth 367.25 ÷ 3.5.
    const out = trackedBalanceNow(tb, 367.254, d);
    expect(out.native).toBe(367.25);
    expect(out.usdToday).toBeCloseTo(367.25 / 3.5, 10);
  });
  it("with no rate, it is left at its dollar figure's place: nothing, not 89,500", () => {
    const out = trackedBalanceNow({ currency: "EUR" as Currency, startingDate: "2026-12-01" }, 100, data());
    expect(out).toEqual({ native: 0, usdToday: 0 });
  });
});
