// Paying off a card (docs/plans/four-from-the-audit.md, 1). What was bought on a credit card counts as spending on the
// day it was logged. Paying the card's bill only moves money, so it's a TRANSFER that left the pool it was paid from:
// linked to the debt when the card is one of the debts (it lowers what's owed), or with a second leg on the card when
// it's a saved card.
import {
  buildTransferTx, debtPayoff, todayISO, uid, withRate,
  type Currency, type LocalFinancials, type PaymentMethod, type StoredDebt, type StoredTransaction,
} from "./localData";
import { debtBalanceMissing } from "./missing";
import { currentLanguage, t } from "./words";

export const CARD_BILL_TEXT = {
  get type() { return t("Paying off a card"); },
  get about() { return t("For a card bill when you logged what you bought with the card. Those entries already count as spending, so this isn't counted again. If you didn't log them, pick Needs instead."); },
  get which() { return t("Which card did you pay off?"); },
  get pick() { return t("Choose the card."); },
  get other() { return t("Another card"); },
  get question() { return t("Is this a card bill? If you logged what you bought with the card, this counts the same spending twice."); },
  get forDebt() { return t("What you bought with this card is already logged? Pick Paying off a card, so it isn't counted twice."); },
};

/** The pick for a card ESSA doesn't have. */
export const OTHER_CARD = "other";

const CARD_WORDS = ["card", "cards", "visa", "mastercard", "amex", "american express", "carte"] as const;
const BILL_WORDS = ["bill", "bills", "payment", "payments", "pay", "paid", "paying", "statement", "balance", "repayment", "payoff", "settle", "settled", "facture"] as const;
const NOT_A_CARD_BILL = ["gift", "sim", "birthday", "greeting", "business"] as const;
/** More of each in the language on the screen. */
const MORE = {
  en: { card: [], bill: [], not: [], alone: [] },
  fr: { card: ["cartes"], bill: ["factures", "paiement", "paiements", "payer", "payé", "payée", "relevé", "solde", "remboursement", "règlement"], not: ["cadeau", "anniversaire", "voeux", "vœux", "visite"], alone: ["carte de crédit", "carte bancaire"] },
  ar: { card: ["بطاقة", "البطاقة", "بطاقات", "كارت", "فيزا", "ماستركارد"], bill: ["فاتورة", "فواتير", "دفعة", "دفع", "دفعت", "سداد", "سددت", "تسديد", "كشف", "رصيد"], not: ["هدية", "عيد", "معايدة", "شريحة", "عمل"], alone: ["بطاقة ائتمان", "بطاقة الائتمان", "كريدت كارد"] },
} as const;

const padded = (s: string): string => ` ${(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")} `;
const has = (text: string, words: readonly string[]) => words.some((w) => text.includes(` ${w} `));

/** A debt whose name says it's a card ("Visa", "Credit card"). */
export function looksLikeCard(name: string): boolean {
  return has(padded(name), [...CARD_WORDS, ...MORE[currentLanguage()].card]);
}

/**
 * A spending entry that reads like a card's bill: a card word with a bill word ("Visa bill"), "credit card" on its own,
 * or exactly the name of a debt that is a card. "Card" alone isn't enough: a birthday card is spending.
 */
export function looksLikeCardBill(description: string, debts: readonly StoredDebt[]): boolean {
  const text = padded(description);
  if (text.trim() === "") return false;
  const more = MORE[currentLanguage()];
  if (has(text, [...NOT_A_CARD_BILL, ...more.not])) return false;
  return has(text, ["credit card", ...more.alone])
    || (looksLikeCard(description) && has(text, [...BILL_WORDS, ...more.bill]))
    || debts.some((d) => looksLikeCard(d.name) && padded(d.name) === text);
}

export interface CardBillTarget { value: string; label: string }

/** The cards a bill can be paid on: each debt still owed, then each saved card but the one it's paid with. */
export function cardBillTargets(data: LocalFinancials, paidWith: { method: PaymentMethod; cardId: string | null }): CardBillTarget[] {
  return [
    ...(data.debts ?? [])
      .filter((d) => debtBalanceMissing(d) || !debtPayoff(d, data.transactions ?? [], data).paidOff)
      .map((d) => ({ value: `debt:${d.id}`, label: d.name })),
    ...(data.cards ?? [])
      .filter((c) => !(paidWith.method === "card" && c.id === paidWith.cardId))
      .map((c) => ({ value: `card:${c.id}`, label: c.label })),
  ];
}

/** What the list shows: the pick while it's still offered, "Another card" when there's none to offer, else nothing yet. */
export function cardBillPick(pick: string, targets: readonly CardBillTarget[]): string {
  if (targets.length === 0) return OTHER_CARD;
  return pick === OTHER_CARD || targets.some((t) => t.value === pick) ? pick : "";
}

/** The entries for one card bill paid: `amount` above zero, in `currency`, from the pool `from`. */
export function buildCardBill(data: LocalFinancials, bill: {
  amount: number; currency: Currency; date: string; description: string; target: string;
  from: { paymentMethod: PaymentMethod; cardId?: string; cardLabel?: string; paymentNote?: string };
}, lbpRate: number): StoredTransaction[] {
  const typed = bill.description.trim();
  const card = (data.cards ?? []).find((c) => `card:${c.id}` === bill.target);
  if (card) {
    const { paymentNote, ...from } = bill.from;
    const source = { ...from, label: from.paymentMethod === "cash" ? "Cash" : from.cardLabel ?? (paymentNote || "Other") };
    const [out, into] = buildTransferTx(bill.amount, bill.currency, source, { paymentMethod: "card", cardId: card.id, cardLabel: card.label, label: card.label }, lbpRate, { date: bill.date });
    return [into, { ...out, ...(typed ? { description: typed } : {}), ...(paymentNote ? { paymentNote } : {}) }];
  }
  const debt = (data.debts ?? []).find((d) => `debt:${d.id}` === bill.target);
  const now = new Date().toISOString();
  return [{
    id: uid(), amount: -bill.amount, currency: bill.currency, bucket: "TRANSFER",
    description: typed || (debt ? `Card bill: ${debt.name}` : "Card bill"), date: bill.date || todayISO(),
    ...bill.from,
    ...(debt ? { debtId: debt.id } : {}),
    createdAt: now, updatedAt: now,
    ...withRate(bill.currency, lbpRate),
  }];
}
