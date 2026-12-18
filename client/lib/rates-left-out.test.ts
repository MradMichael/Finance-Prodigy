// An amount in a currency with no rate on its day counts as $0 in the period's totals, and nothing said so: 100 EUR
// spent on 5 Dec, with EUR's first rate set on 10 Dec, just vanished from Spent. Home now names each currency that
// leaves something out of this period's totals, so the gap can be fixed on the Currency screen.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { currenciesLeftOut, leftOutLine } from "./ratesLeftOut";
import { DEFAULT_DATA, type LocalFinancials, type StoredRecurring, type StoredTransaction } from "./localData";

const row = (id: string, amount: number, currency: string, date: string, bucket: StoredTransaction["bucket"] = "WANTS", extra: Partial<StoredTransaction> = {}) =>
  ({ id, amount, currency, bucket, category: "dining", description: id, date, createdAt: `${date}T12:00:00.000Z`, paymentMethod: "cash", type: "EXPENSE", ...extra }) as StoredTransaction;
const bill = (id: string, currency: string): StoredRecurring =>
  ({ id, name: id, emoji: "R", amount: 50, currency, frequency: "monthly", bucket: "NEEDS", startDate: "2026-01-01", endDate: null, totalAmount: null, confirmCutoverDate: "2027-06-01", createdAt: "2026-01-01T00:00:00.000Z" }) as StoredRecurring; // an older bill, still counted as a monthly estimate
const data = (transactions: StoredTransaction[], recurring: StoredRecurring[] = []) => ({
  ...DEFAULT_DATA, userName: "T", income: 1000, cycleStartDay: 1, lbpRate: 90_000,
  rates: { EUR: { live: 0.95, log: [{ from: "2026-12-10", value: 0.9 }] } },
  transactions, recurring,
}) as unknown as LocalFinancials;

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 15, 12)); });
afterEach(() => { vi.useRealTimers(); });

it("names a currency whose entry is dated before its first rate", () => {
  expect(currenciesLeftOut(data([row("a", 100, "EUR", "2026-12-05")]), new Date())).toEqual(["EUR"]);
});

it("names nothing once the entry's day has a rate", () => {
  expect(currenciesLeftOut(data([row("a", 100, "EUR", "2026-12-12")]), new Date())).toEqual([]);
});

it("never names dollars or lira, and looks only at this period", () => {
  const d = data([row("u", 10, "USD", "2026-12-05"), row("l", 900_000, "LBP", "2026-12-05"), row("old", 100, "EUR", "2026-11-20")]);
  expect(currenciesLeftOut(d, new Date())).toEqual([]);
});

it("leaves out what the totals leave out anyway: a transfer and a row with no amount", () => {
  const d = data([row("t", 100, "EUR", "2026-12-05", "TRANSFER"), row("m", null as unknown as number, "EUR", "2026-12-05")]);
  expect(currenciesLeftOut(d, new Date())).toEqual([]);
});

it("names income and saving too, and a bill in a currency with no rate, each currency once", () => {
  const d = data([row("i", 100, "EUR", "2026-12-02", "INCOME"), row("s", 100, "EUR", "2026-12-03", "SAVINGS")], [bill("gym", "GBP"), bill("club", "GBP")]);
  expect(currenciesLeftOut(d, new Date())).toEqual(["EUR", "GBP"]);
});

it("says which currencies, in plain words", () => {
  expect(leftOutLine(["EUR"])).toBe("Some EUR amounts aren't counted this period, because EUR had no rate on their day. You can set one on the Currency screen.");
  expect(leftOutLine(["EUR", "GBP"])).toBe("Some EUR and GBP amounts aren't counted this period, because those currencies had no rate on their day. You can set one on the Currency screen.");
  expect(leftOutLine(["EUR", "GBP", "CHF"])).toBe("Some EUR, GBP and CHF amounts aren't counted this period, because those currencies had no rate on their day. You can set one on the Currency screen.");
});
