// Paying off a card (docs/plans/four-from-the-audit.md, 1): audit 2.2, a $300 purchase and then its $300 card bill
// showed $600 spent. The bill moves money: it lowers the debt and the pool it was paid from, and isn't spending.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { buildCardBill, cardBillPick, cardBillTargets, looksLikeCard, looksLikeCardBill, OTHER_CARD } from "./cardBill";
import { buildDebtPaymentTx, debtPayoff, derivedDebtBalance, retagBucketAmount, DEFAULT_DATA, type LocalFinancials, type StoredCard, type StoredDebt, type StoredTransaction } from "./localData";
import { computeDashboard } from "./computeDashboard";
import { debtPaymentsDue } from "./debtPaymentsDue";
import { buildMonthlyReport } from "./monthlyReport";
import type { CycleKey } from "./period";
import { speak } from "./words";
import { FR } from "./words/fr";
import { AR } from "./words/ar";

const NOW = new Date(2026, 10, 20, 12);
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

const VISA = { id: "d1", name: "Visa", openingBalance: 300, balance: 300, apr: 0, minPayment: 50, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" } as StoredDebt;
const CARD: StoredCard = { id: "c1", type: "Visa", last4: "1234", label: "Visa •••• 1234" };
const NEO: StoredCard = { id: "c2", type: "Mastercard", last4: "9999", label: "Mastercard •••• 9999" };
const bought = { id: "t1", amount: 300, currency: "USD", bucket: "WANTS", description: "Shoes", date: "2026-11-05", paymentMethod: "card", cardId: "c1" } as StoredTransaction;
const data = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 2000, lbpRate: 89_500, debts: [VISA], cards: [CARD], transactions: [bought], ...o }) as LocalFinancials;
const bill = (d: LocalFinancials, target: string, o: { currency?: string; amount?: number; description?: string } = {}) =>
  buildCardBill(d, { amount: 300, currency: "USD", date: "2026-11-20", description: "", target, from: { paymentMethod: "cash" }, ...o }, 89_500);

describe("a card that's one of the debts", () => {
  it("the same $300 counts once, and the debt is paid off", () => {
    const d = data();
    const rows = bill(d, "debt:d1");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ bucket: "TRANSFER", amount: -300, debtId: "d1", paymentMethod: "cash", description: "Card bill: Visa", date: "2026-11-20" });
    const after = { ...d, transactions: [...rows, bought] };
    expect(computeDashboard(after).month.totalSpend).toBe(300);
    expect(derivedDebtBalance(VISA, after.transactions, after)).toBe(0);
    expect(debtPayoff(VISA, after.transactions, after)).toEqual({ paidOff: true, on: "2026-11-20" });
  });

  it("from the debt's own Pay sheet: the same row", () => {
    const row = buildDebtPaymentTx(VISA, 120, "TRANSFER", 89_500, { paymentMethod: "cash", date: "2026-11-20" });
    expect(row).toMatchObject({ bucket: "TRANSFER", amount: -120, debtId: "d1" });
    expect(derivedDebtBalance(VISA, [row], data())).toBe(180);
  });

  it("net worth doesn't move: cash and the debt go down together", () => {
    const cash = { id: "b1", name: "Cash", paymentMethod: "cash", currency: "USD", startingBalance: 1000, startingDate: "2026-11-01" };
    const d = data({ trackedBalances: [cash] as never });
    const before = computeDashboard(d).netWorth.total;
    const after = computeDashboard({ ...d, transactions: [...bill(d, "debt:d1"), bought] });
    expect(after.netWorth.total).toBe(before);
    expect(after.balanceChecks[0].nowNative).toBe(700);
  });

  it("a bill in another currency comes off the debt at its day's rate", () => {
    const d = data();
    const rows = bill(d, "debt:d1", { currency: "LBP", amount: 8_950_000 });
    expect(derivedDebtBalance(VISA, rows, d)).toBe(200);
  });

  it("covers the minimum still due this cycle, and the monthly report lists it as paid", () => {
    const d = data();
    expect(debtPaymentsDue(d, NOW)).toHaveLength(1);
    const after = { ...d, transactions: [...bill(d, "debt:d1"), bought] };
    expect(debtPaymentsDue(after, NOW)).toEqual([]);
    const report = buildMonthlyReport(after, "2026-11" as CycleKey, NOW);
    expect(report.bills.lines).toEqual([{ label: "Visa", usd: 300 }]);
    expect(report.whereItWent.total).toBe(300);
  });

  it("a payment logged as Needs and changed to Transfer still lowers the debt (it raised it)", () => {
    const paid = buildDebtPaymentTx(VISA, 100, "NEEDS", 89_500, { paymentMethod: "cash" });
    const changed = { ...paid, bucket: "TRANSFER" as const, amount: retagBucketAmount("NEEDS", "TRANSFER", 100) };
    expect(changed.amount).toBe(-100);
    expect(derivedDebtBalance(VISA, [changed], data())).toBe(200);
  });
});

describe("a saved card, or one ESSA doesn't have", () => {
  it("a saved card: an ordinary transfer's two legs, keeping what was typed", () => {
    const rows = bill(data(), "card:c1", { description: "October bill" });
    expect(rows.map((t) => [t.bucket, t.paymentMethod, t.cardId ?? null, t.amount, t.description])).toEqual([
      ["TRANSFER", "card", "c1", 300, "Transfer from Cash"],
      ["TRANSFER", "cash", null, -300, "October bill"],
    ]);
    expect(rows[0].linkedPaymentId).toBe(rows[1].linkedPaymentId);
    expect(computeDashboard(data({ transactions: [...rows, bought] })).month.totalSpend).toBe(300);
  });

  it("another card: one entry that leaves the pool", () => {
    expect(bill(data(), OTHER_CARD)).toEqual([expect.objectContaining({ bucket: "TRANSFER", amount: -300, description: "Card bill", paymentMethod: "cash" })]);
  });
});

describe("the cards offered", () => {
  it("debts still owed, then saved cards but the one it's paid with", () => {
    const d = data({ cards: [CARD, NEO] });
    expect(cardBillTargets(d, { method: "card", cardId: "c2" })).toEqual([{ value: "debt:d1", label: "Visa" }, { value: "card:c1", label: CARD.label }]);
    const paid = { ...d, transactions: bill(d, "debt:d1") };
    expect(cardBillTargets(paid, { method: "cash", cardId: null }).map((t) => t.value)).toEqual(["card:c1", "card:c2"]);
  });

  it("nothing is picked until the person picks, unless there's nothing to pick from", () => {
    const targets = cardBillTargets(data(), { method: "cash", cardId: null });
    expect(cardBillPick("", targets)).toBe("");
    expect(cardBillPick("card:gone", targets)).toBe("");
    expect(cardBillPick("debt:d1", targets)).toBe("debt:d1");
    expect(cardBillPick("", [])).toBe(OTHER_CARD);
  });
});

describe("when the form asks", () => {
  it.each(["Visa bill", "credit card", "Paid Mastercard", "card payment October", "VISA", "Amex statement"])("%s reads like a card's bill", (s) => {
    expect(looksLikeCardBill(s, [VISA])).toBe(true);
  });
  it.each(["", "Groceries", "Birthday card", "Gift card payment", "Card", "Postcards", "Business cards bill", "SIM card payment", "Phone bill"])("%s doesn't", (s) => {
    expect(looksLikeCardBill(s, [VISA])).toBe(false);
  });
  it("a debt's name", () => {
    expect(["Visa", "Credit card", "Card"].map(looksLikeCard)).toEqual([true, true, true]);
    expect(["Car loan", "Loan from Dad", "Cardiologist"].map(looksLikeCard)).toEqual([false, false, false]);
  });
});

describe("when the form asks, in the language on the screen", () => {
  afterEach(() => speak("en", {}));
  const card = (s: string) => looksLikeCardBill(s, []);
  it("French", () => {
    speak("fr", FR);
    expect(["Facture carte Visa", "Carte de crédit", "Paiement carte octobre", "Visa bill"].filter((s) => !card(s))).toEqual([]);
    expect(["Carte cadeau", "Carte d’anniversaire", "Courses", "Facture téléphone"].filter(card)).toEqual([]);
  });
  it("Arabic", () => {
    speak("ar", AR);
    expect(["فاتورة البطاقة", "بطاقة ائتمان", "سداد فيزا", "Visa bill"].filter((s) => !card(s))).toEqual([]);
    expect(["بطاقة هدية", "بقالة", "فاتورة الهاتف"].filter(card)).toEqual([]);
  });
});
