// Phase 9-N, phase 3 (plan "ESSA beyond two currencies", owner: "Build phases 1 to 3"): every conversion between two
// currencies goes through USD, and the limits that were tuned to LBP become per currency. USD/LBP results stay exactly
// as before (the golden-9n test holds that for whole screens; the cases here pin each function).
// Perturbations (each turns a test here red): inCurrencyOn keeps its old LBP-only formula for every pair; a goal funded
// in another currency ignores the row's own lbpRateAtEntry; the mistyped-entry threshold isn't scaled by the rate (or
// LBP's moves off 500); the money limit ignores the currency's own rate; the close reads the live rate instead of the
// closing period's; the statement re-anchor rounds every currency to whole units.
import { describe, it, expect } from "vitest";
import {
  DEFAULT_DATA, migrateFinancials, rateOn, inCurrencyOn, contributionToGoal, debtPaidSoFar, moneyMaxFor, MONEY_MAX_USD,
  toUSDAtClose, statementBalanceIn,
  type Currency, type LocalFinancials, type StoredTransaction, type StoredDebt, type StoredGoal,
} from "./localData";
import { looksLikeMistyped, looksLikeMistypedLbp } from "./entryGuards";
import { rateBoundsFor } from "./currencyBook";
import { asCycleKey } from "./period";

type Book = { live: number; log: { from: string; value: number }[] };
const book = (live: number, log: [string, number][]): Book => ({ live, log: log.map(([from, value]) => ({ from, value })) });

function data(over: Partial<LocalFinancials> = {}): LocalFinancials {
  const d = migrateFinancials({
    ...JSON.parse(JSON.stringify(DEFAULT_DATA)),
    lbpRate: 89500,
    lbpRateLog: [{ from: "2026-01-01", value: 89500 }],
    ...over,
  });
  return {
    ...d,
    rates: {
      ...d.rates,
      AED: book(3.5, [["2026-01-01", 3.6725], ["2026-12-06", 3.5]]),
      EUR: book(0.95, [["2026-01-01", 0.92], ["2026-12-01", 0.95]]),
    },
  };
}

function tx(id: string, date: string, amount: number, currency: string, extra: Partial<StoredTransaction> = {}): StoredTransaction {
  return {
    id, amount, currency: currency as Currency, bucket: "SAVINGS", category: "savings", description: id, date,
    createdAt: `${date}T08:00:00.000Z`, paymentMethod: "cash", type: "EXPENSE", ...extra,
  } as StoredTransaction;
}

describe("9-N phase 3: inCurrencyOn goes through USD", () => {
  const d = data();
  it("USD and LBP give exactly what the old formula gave", () => {
    const r = rateOn(d, "2026-11-10");
    expect(inCurrencyOn(d, 1_790_000, "LBP", "USD", "2026-11-10")).toBe(1_790_000 / r);
    expect(inCurrencyOn(d, 20, "USD", "LBP", "2026-11-10")).toBe(20 * r);
    expect(inCurrencyOn(d, 20, undefined, "LBP", "2026-11-10")).toBe(20 * r);
  });
  it("AED 367.25 in euros: ÷ 3.6725 × 0.92 = €92", () => {
    expect(inCurrencyOn(d, 367.25, "AED" as Currency, "EUR" as Currency, "2026-11-10")).toBeCloseTo(92, 10);
  });
  it("€92 in dollars is $100, not $84.64 (the old formula multiplied)", () => {
    expect(inCurrencyOn(d, 92, "EUR" as Currency, "USD", "2026-11-10")).toBeCloseTo(100, 10);
  });
  it("a currency with no rate that day is left out (0), never priced at 89,500", () => {
    expect(inCurrencyOn(d, 100, "GBP" as Currency, "USD", "2026-11-10")).toBe(0);
    expect(inCurrencyOn(d, 100, "AED" as Currency, "EUR" as Currency, "2025-06-01")).toBe(0);
  });
  it("a euro debt paid in dirhams comes down by the euros the dirhams were worth on the day", () => {
    const debt = { id: "d1", name: "Loan", currency: "EUR", openingBalance: 500 } as unknown as StoredDebt;
    const dd = data({ transactions: [tx("p1", "2026-11-10", 367.25, "AED", { debtId: "d1" })] });
    expect(debtPaidSoFar(debt, dd.transactions, dd)).toBeCloseTo(92, 10);
  });
});

describe("9-N phase 3: a goal funded in another currency", () => {
  const d = data();
  const goal = (currency: string) => ({ id: "g1", name: "Trip", currency }) as unknown as StoredGoal;
  it("LBP into a USD goal and USD into an LBP goal: exactly as before, at the row's own rate", () => {
    const t1 = tx("a", "2026-11-10", 1_000_000, "LBP", { lbpRateAtEntry: 100_000 });
    expect(contributionToGoal(t1 as never, goal("USD"), d)).toBe(10);
    const t2 = tx("b", "2026-11-10", 10, "USD");
    expect(contributionToGoal(t2 as never, goal("LBP"), d)).toBe(10 * rateOn(d, "2026-11-10"));
  });
  it("L£1,000,000 into a euro goal: ÷ the row's own 100,000 × 0.92 = €9.20", () => {
    const t = tx("c", "2026-11-10", 1_000_000, "LBP", { lbpRateAtEntry: 100_000 });
    expect(contributionToGoal(t as never, goal("EUR"), d)).toBeCloseTo(9.2, 10);
  });
  it("AED into a euro goal goes through USD at the day's rates", () => {
    const t = tx("d", "2026-12-07", 35, "AED"); // ÷ 3.5 = $10, × 0.95 = €9.50
    expect(contributionToGoal(t as never, goal("EUR"), d)).toBeCloseTo(9.5, 10);
  });
  it("euros into a dollar goal is $100 for €92", () => {
    expect(contributionToGoal(tx("e", "2026-11-10", 92, "EUR") as never, goal("USD"), d)).toBeCloseTo(100, 10);
  });
  it("a stored goalAmount still wins, and a pair with no rate counts 0", () => {
    expect(contributionToGoal(tx("f", "2026-11-10", 92, "EUR", { goalAmount: 7 }) as never, goal("USD"), d)).toBe(7);
    expect(contributionToGoal(tx("g", "2026-11-10", 50, "GBP") as never, goal("USD"), d)).toBe(0);
  });
});

describe("9-N phase 3: the mistyped-entry question, per currency", () => {
  it("LBP stays exactly L£500, whatever its rate", () => {
    for (const rate of [89_500, 150_000, 1_500]) {
      expect(looksLikeMistyped(499, "LBP", rate)).toBe(true);
      expect(looksLikeMistyped(500, "LBP", rate)).toBe(false);
      expect(looksLikeMistyped(0, "LBP", rate)).toBe(false);
    }
    expect(looksLikeMistypedLbp(499, "LBP")).toBe(true);
    expect(looksLikeMistypedLbp(500, "LBP")).toBe(false);
    expect(looksLikeMistypedLbp(400, "USD")).toBe(false);
  });
  it("a currency under 1,000 per dollar is never questioned: SAR 400 is a real amount", () => {
    expect(looksLikeMistyped(400, "SAR", 3.75)).toBe(false);
    expect(looksLikeMistyped(1, "JPY", 150)).toBe(false);
    expect(looksLikeMistyped(5, "USD", 1)).toBe(false);
  });
  it("a currency of 1,000 or more per dollar: 500 scaled by its rate against LBP's 89,500", () => {
    // IRR at 42,000: 500 × 42,000 ÷ 89,500 = 234.6
    expect(looksLikeMistyped(234, "IRR", 42_000)).toBe(true);
    expect(looksLikeMistyped(235, "IRR", 42_000)).toBe(false);
    // VND at 179,000 (twice LBP's): 1,000
    expect(looksLikeMistyped(999, "VND", 179_000)).toBe(true);
    expect(looksLikeMistyped(1_000, "VND", 179_000)).toBe(false);
  });
  it("with no rate there's nothing to compare against, so no question", () => {
    expect(looksLikeMistyped(10, "IRR", null)).toBe(false);
  });
});

describe("9-N phase 3: limits per currency", () => {
  it("LBP's rate box keeps 100 to 10,000,000; USD is fixed at 1; another currency takes any positive rate up to 10,000,000", () => {
    expect(rateBoundsFor("LBP")).toEqual({ min: 100, max: 10_000_000 });
    expect(rateBoundsFor("USD")).toEqual({ min: 1, max: 1 });
    expect(rateBoundsFor("KWD")).toEqual({ min: 0.0001, max: 10_000_000 });
    expect(rateBoundsFor("EUR")).toEqual({ min: 0.0001, max: 10_000_000 });
  });
  it("the largest amount is $100,000,000 in the currency's own units", () => {
    const d = data();
    expect(moneyMaxFor("USD", 89_500)).toBe(MONEY_MAX_USD);
    expect(moneyMaxFor("LBP", 89_500)).toBe(MONEY_MAX_USD * 89_500);
    expect(moneyMaxFor("LBP", 89_500, d.rates)).toBe(MONEY_MAX_USD * 89_500);
    expect(moneyMaxFor("AED" as Currency, 89_500, d.rates)).toBe(MONEY_MAX_USD * 3.5);
    expect(moneyMaxFor("EUR" as Currency, 89_500, d.rates)).toBe(MONEY_MAX_USD * 0.95);
  });
  it("a currency with no rate keeps the dollar limit, never LBP's", () => {
    expect(moneyMaxFor("GBP" as Currency, 89_500, data().rates)).toBe(MONEY_MAX_USD);
    expect(moneyMaxFor("AED" as Currency, 89_500)).toBe(MONEY_MAX_USD);
  });
});

describe("9-N phase 3: a period close counts each account through USD", () => {
  const d = data();
  const nov = asCycleKey("2026-11");
  it("USD as is, LBP at the close's own lira rate: exactly what toUSD gave", () => {
    expect(toUSDAtClose(d, 250, "USD", nov, 90_000)).toBe(250);
    expect(toUSDAtClose(d, 250, undefined, nov, 90_000)).toBe(250);
    expect(toUSDAtClose(d, 9_000_000, "LBP", nov, 90_000)).toBe(100);
  });
  it("another currency at its rate on the period's last day, not today's", () => {
    // November's last day is the 30th: EUR was 0.92 then (0.95 from 1 Dec), AED 3.6725 (3.5 from 6 Dec).
    expect(toUSDAtClose(d, 92, "EUR", nov, 90_000)).toBeCloseTo(100, 10);
    expect(toUSDAtClose(d, 367.25, "AED", nov, 90_000)).toBeCloseTo(100, 10);
    expect(toUSDAtClose(d, 95, "EUR", asCycleKey("2026-12"), 90_000)).toBeCloseTo(100, 10);
  });
  it("a currency with no rate at the period's end gives null: the close can't count it", () => {
    expect(toUSDAtClose(d, 50, "GBP", nov, 90_000)).toBeNull();
    expect(toUSDAtClose(d, 50, "EUR", asCycleKey("2025-06"), 90_000)).toBeNull();
  });
});

describe("9-N phase 3: a dollar statement re-anchors a balance in its own currency", () => {
  const d = data();
  it("USD as is; LBP at the day's rate, whole lira, exactly as before", () => {
    expect(statementBalanceIn(d, 123.45, "USD", "2026-11-10")).toBe(123.45);
    expect(statementBalanceIn(d, 123.45, "LBP", "2026-11-10")).toBe(Math.round(123.45 * rateOn(d, "2026-11-10")));
  });
  it("another currency at the day's rate, to its own decimals", () => {
    expect(statementBalanceIn(d, 100, "AED", "2026-11-10")).toBe(367.25);
    expect(statementBalanceIn(d, 33.33, "EUR", "2026-11-10")).toBe(30.66); // 30.6636
    expect(statementBalanceIn(d, 10, "KWD", "2026-11-10")).toBeNull(); // no rate
  });
});
