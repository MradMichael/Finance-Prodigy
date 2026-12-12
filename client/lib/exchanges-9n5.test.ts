// Phase 9-N, phase 5 (plan "ESSA beyond two currencies": "changing money into a ledger currency is a two-leg
// transfer, generalising CUR-06"; owner, 12 Dec: keep going through the phases). Red first against the 4b branch.
// Perturbations (each turns a test here red): a leg keeps CUR-06's USD/LBP whatever was asked; a euro leg is given a
// lira rate; dollars stop counting as received once a third currency exists, or count before it; lira may be paid in
// another currency; a euro pool doesn't move by exactly what was received.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildLedgerExchange, buildLiraExchange, exchangeKind, exchangePaidCodes } from "./foreignCash";
import { computeDashboard } from "./computeDashboard";
import { DEFAULT_DATA, migrateFinancials, addCurrency, type Currency, type LocalFinancials, type TrackedBalance } from "./localData";
import { isReimbursement } from "./trips";

const NOW = new Date(2026, 11, 12, 10);
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); });

const EUR = "EUR" as Currency;
const USD = "USD" as Currency;
const base = (o: Partial<LocalFinancials> = {}) => migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 3000, lbpRate: 89_500, ...o });
const withEur = (d: LocalFinancials = base()) => addCurrency(d, "EUR", 0.92, NOW);
const toEuros = () => buildLedgerExchange({ date: "2026-12-05", paid: 100, paidCurrency: USD, from: { paymentMethod: "card", cardId: "c1", cardLabel: "NEO" }, received: 92, receivedCurrency: EUR, to: { paymentMethod: "cash" } }, 89_500);

describe("the two rows", () => {
  it("dollars into euros: out of the card in dollars, into cash in euros, transfers, linked, no lira rate", () => {
    const [out, inn] = toEuros();
    expect(out).toMatchObject({ amount: -100, currency: "USD", bucket: "TRANSFER", paymentMethod: "card", cardId: "c1", description: "Exchange to EUR", date: "2026-12-05" });
    expect(inn).toMatchObject({ amount: 92, currency: "EUR", bucket: "TRANSFER", paymentMethod: "cash", description: "Exchange from USD", date: "2026-12-05" });
    expect(inn.linkedPaymentId).toBe(out.linkedPaymentId);
    expect(out.lbpRateAtEntry).toBeUndefined();
    expect(inn.lbpRateAtEntry).toBeUndefined();
    expect(out.fx).toBeUndefined();
  });
  it("euros back into dollars", () => {
    const [out, inn] = buildLedgerExchange({ date: "2026-12-06", paid: 46, paidCurrency: EUR, from: { paymentMethod: "cash" }, received: 50, receivedCurrency: USD, to: { paymentMethod: "cash" } }, 89_500);
    expect([out.amount, out.currency, out.description, inn.amount, inn.currency, inn.description]).toEqual([-46, "EUR", "Exchange to USD", 50, "USD", "Exchange from EUR"]);
  });
  it("euros into lira: the lira leg alone keeps the lira rate", () => {
    const [out, inn] = buildLedgerExchange({ date: "2026-12-06", paid: 92, paidCurrency: EUR, from: { paymentMethod: "cash" }, received: 8_950_000, receivedCurrency: "LBP", to: { paymentMethod: "cash" } }, 89_500);
    expect(out.lbpRateAtEntry).toBeUndefined();
    expect(inn).toMatchObject({ currency: "LBP", lbpRateAtEntry: 89_500 });
  });
  it("dollars into lira are still CUR-06's two rows", () => {
    const [out, inn] = buildLiraExchange({ date: "2026-10-05", paid: 100, from: { paymentMethod: "cash" }, received: 8_900_000, to: { paymentMethod: "cash" } }, 89_500);
    expect([out.currency, out.description, out.lbpRateAtEntry, inn.currency, inn.description, inn.lbpRateAtEntry]).toEqual(["USD", "Exchange to LBP", undefined, "LBP", "Exchange from USD", 89_500]);
  });
});

describe("which exchanges are transfers", () => {
  it("lira always; another currency once it's one of yours; dollars only once a third currency exists", () => {
    expect(exchangeKind(["USD", "LBP"], "LBP")).toBe("ledger");
    expect(exchangeKind(["USD", "LBP"], "EUR")).toBe("cash");
    expect(exchangeKind(["USD", "LBP"], "USD")).toBeNull();
    expect(exchangeKind(["USD", "LBP", "EUR"], "EUR")).toBe("ledger");
    expect(exchangeKind(["USD", "LBP", "EUR"], "USD")).toBe("ledger");
    expect(exchangeKind(["USD", "LBP", "EUR"], "GBP")).toBe("cash");
    expect(exchangeKind(["USD", "LBP", "EUR"], "EU")).toBeNull();
  });
  it("paid in any of yours but the one received; lira in dollars only", () => {
    expect(exchangePaidCodes(["USD", "LBP", "EUR"], "EUR")).toEqual(["USD", "LBP"]);
    expect(exchangePaidCodes(["USD", "LBP", "EUR"], "USD")).toEqual(["LBP", "EUR"]);
    expect(exchangePaidCodes(["USD", "LBP", "EUR"], "LBP")).toEqual(["USD"]);
  });
});

describe("what it does to your money", () => {
  const CARD: TrackedBalance = { id: "tb-card", name: "NEO", paymentMethod: "card", cardId: "c1", startingBalance: 500, startingDate: "2026-12-01", currency: "USD" };
  const EURO_CASH = { id: "tb-eur", name: "Euro cash", paymentMethod: "cash", startingBalance: 10, startingDate: "2026-12-01", currency: EUR } as TrackedBalance;
  it("the card loses exactly $100 and the euro cash gains exactly €92", () => {
    const d = computeDashboard(withEur(base({ cards: [{ id: "c1", type: "Other", last4: "4242", label: "NEO" }], trackedBalances: [CARD, EURO_CASH], transactions: toEuros() })));
    expect(d.balanceChecks.find((b) => b.id === "tb-card")!.nowNative).toBe(400);
    expect(d.balanceChecks.find((b) => b.id === "tb-eur")!.nowNative).toBe(102);
  });
  it("not spending, and the euro leg isn't a reimbursement", () => {
    const rows = toEuros();
    expect(computeDashboard(withEur(base({ transactions: rows }))).month.totalSpend).toBe(computeDashboard(withEur()).month.totalSpend);
    expect(isReimbursement(rows[1], rows)).toBe(false);
  });
});
