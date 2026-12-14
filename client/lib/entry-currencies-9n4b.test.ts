// Phase 9-N, phase 4b (plan "ESSA beyond two currencies"; owner, 12 Dec: "Can't you work on another part in the
// meantime?", relayed as phase 4b): entries, recurring items and debts in any of the person's currencies, each row at
// its own day's rate. The library pieces: an entry's dollars today, the mistyped-amount question against the
// currency's own rate, "Spend by currency" for a third currency, "Log again" keeping a euro row in euros, and a
// confirmed euro bill or a new euro debt stored without a lira rate. An account with only USD and LBP sees no change
// (the last cases, and golden-9n for whole screens).
// Perturbations (each turns a test here red): the salary check treats euros as dollars; the mistyped check ignores
// rates for currencies of 1,000 or more per dollar; spend by currency leaves a third currency out or prices it at the
// lira rate; "Log again" turns euros into dollars; a euro row gets a lira rate stored.
import { describe, it, expect } from "vitest";
import {
  DEFAULT_DATA, migrateFinancials, addCurrency, entryAmountUSDToday, buildRecurringConfirmLog, buildNewDebt,
  makeToUSDOn, type Currency, type LocalFinancials, type StoredTransaction, type StoredRecurring,
} from "./localData";
import { looksLikeMistypedIn } from "./entryGuards";
import { computeSpendByCurrency } from "./computeDashboard";
import { logAgainEntry } from "./logAgain";
import type { CycleKey } from "./period";

const NOW = new Date(2026, 11, 12, 10, 0, 0); // 12 Dec 2026
const EUR = "EUR" as Currency;
const IRR = "IRR" as Currency;
const DEC = "2026-12" as CycleKey;

function data(over: Partial<LocalFinancials> = {}): LocalFinancials {
  return migrateFinancials({
    ...JSON.parse(JSON.stringify(DEFAULT_DATA)),
    income: 3000,
    lbpRate: 89500,
    lbpRateLog: [{ from: "2026-01-01", value: 89500 }],
    ...over,
  });
}
const withEur = (d: LocalFinancials) => addCurrency(d, "EUR", 0.92, new Date(2026, 10, 1, 9));

const tx = (id: string, amount: number, currency: string, date: string, bucket: StoredTransaction["bucket"] = "WANTS", extra: Partial<StoredTransaction> = {}): StoredTransaction =>
  ({ id, amount, currency: currency as Currency, bucket, description: id, date, paymentMethod: "cash", createdAt: `${date}T08:00:00.000Z`, ...extra } as StoredTransaction);
// Counted by the screen only before its switch to confirm-on-due (confirmCutoverDate); after it, a bill counts as the
// row its confirmation logs.
const rec = (id: string, amount: number, currency: string, startDate = "2026-12-01"): StoredRecurring =>
  ({ id, name: id, emoji: "🔁", amount, currency: currency as Currency, frequency: "monthly", bucket: "NEEDS", startDate, endDate: null, totalAmount: null, confirmCutoverDate: "2027-01-15", createdAt: `${startDate}T08:00:00.000Z` } as StoredRecurring);

describe("an entry's dollars today (the salary check)", () => {
  it("euros divide by the euro rate: EUR 2,760 at 0.92 is $3,000", () => {
    expect(entryAmountUSDToday(withEur(data()), 2760, EUR)).toBeCloseTo(3000, 9);
  });
  it("lira and dollars as before", () => {
    expect(entryAmountUSDToday(data(), 268_500_000, "LBP")).toBe(3000);
    expect(entryAmountUSDToday(data(), 3000, "USD")).toBe(3000);
  });
  it("a currency with no rate gives no figure, never one-for-one", () => {
    expect(entryAmountUSDToday(data(), 2760, EUR)).toBeNull();
  });
});

describe("the mistyped-amount question, against the currency's own rate", () => {
  const withIrr = addCurrency(data(), "IRR", 42_000, NOW);
  it("IRR at 42,000: below 500 × 42,000 ÷ 89,500 (234.6) is asked, above is not", () => {
    expect(looksLikeMistypedIn(withIrr, 200, IRR)).toBe(true);
    expect(looksLikeMistypedIn(withIrr, 300, IRR)).toBe(false);
  });
  it("a euro amount is never asked, however small", () => {
    expect(looksLikeMistypedIn(withEur(data()), 0.5, EUR)).toBe(false);
  });
  it("lira stays exactly below L£500, whatever the rate", () => {
    expect(looksLikeMistypedIn(data({ lbpRate: 20_000 }), 499, "LBP")).toBe(true);
    expect(looksLikeMistypedIn(data(), 500, "LBP")).toBe(false);
    expect(looksLikeMistypedIn(data(), 0, "LBP")).toBe(false);
  });
});

describe("Spend by currency", () => {
  it("a euro spend shows in euros and in dollars at today's rate", () => {
    const d = withEur(data({ transactions: [tx("dinner", 46, EUR, "2026-12-05"), tx("taxi", 10, "USD", "2026-12-06")] }));
    const s = computeSpendByCurrency(d, DEC, NOW, 1);
    expect(s.usd).toBe(10);
    expect(s.others).toHaveLength(1);
    expect(s.others[0].code).toBe("EUR");
    expect(s.others[0].native).toBe(46);
    expect(s.others[0].usd).toBeCloseTo(50, 9);
  });
  it("a euro bill counts in its own currency", () => {
    const d = withEur(data({ recurring: [rec("gym", 23, EUR)] }));
    const s = computeSpendByCurrency(d, DEC, NOW, 1);
    expect(s.others[0]).toMatchObject({ code: "EUR", native: 23 });
  });
  it("income and other cycles stay out, as for dollars and lira", () => {
    const d = withEur(data({ transactions: [tx("refund", 46, EUR, "2026-12-05", "INCOME"), tx("old", 46, EUR, "2026-11-05")] }));
    expect(computeSpendByCurrency(d, DEC, NOW, 1).others).toEqual([]);
  });
  it("dollars and lira are what the Currency screen counted before", () => {
    const d = data({ transactions: [tx("a", 12, "USD", "2026-12-03"), tx("b", 895_000, "LBP", "2026-12-04"), tx("c", 7, "USD", "2026-12-04", "NEEDS")], recurring: [rec("rent", 400, "USD"), rec("gen", 1_790_000, "LBP")] });
    expect(computeSpendByCurrency(d, DEC, NOW, 1)).toEqual({ usd: 419, lbp: 2_685_000, others: [] });
  });
});

describe("rows in a third currency are stored without a lira rate", () => {
  it("Log again keeps a euro row in euros", () => {
    expect(logAgainEntry(tx("dinner", 46, EUR, "2026-12-05"), [])?.currency).toBe("EUR");
    expect(logAgainEntry(tx("dinner", 895_000, "LBP", "2026-12-05"), [])?.currency).toBe("LBP");
    expect(logAgainEntry(tx("dinner", 9, "USD", "2026-12-05"), [])?.currency).toBe("USD");
  });
  it("a confirmed euro bill is a euro row, priced at its own day's euro rate", () => {
    const d = withEur(data({ recurring: [rec("gym", 23, EUR)] }));
    const built = buildRecurringConfirmLog(d.recurring[0], 89_500, new Date(Date.UTC(2026, 11, 1)))!;
    expect(built.tx.currency).toBe("EUR");
    expect(built.tx.lbpRateAtEntry).toBeUndefined();
    expect(makeToUSDOn(d)(built.tx.amount!, built.tx.currency, built.tx.date)).toBeCloseTo(25, 9);
  });
  it("a new euro debt keeps its currency and no lira rate", () => {
    const debt = buildNewDebt({ name: "Loan", balance: 920, apr: 0, minPayment: 0, currency: EUR }, 89_500);
    expect(debt.currency).toBe("EUR");
    expect(debt.lbpRateAtEntry).toBeUndefined();
  });
});
