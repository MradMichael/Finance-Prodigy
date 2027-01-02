// How a bill is paid (docs/plans/bill-paid-with.md). A recurring bill remembers it (StoredRecurring.paymentMethod and its
// card), and every payment logged for the bill comes off that balance. A bill that doesn't say yet is asked about once, at
// its first payment, when there's a card saved to choose; with no card saved it's cash.
import { cardRef, edited, type LocalFinancials, type PaymentMethod, type StoredCard, type StoredRecurring } from "./localData";
import { t } from "./words";

export type PaidWith = { paymentMethod: PaymentMethod; cardId?: string; cardLabel?: string };

/** The way picked on a form, or null while nothing is picked, or "card" is but no card. */
export function pickedPaidWith(cards: StoredCard[], method: PaymentMethod | null, cardId: string | null): PaidWith | null {
  if (!method) return null;
  const ref = cardRef(cards, method, cardId);
  if (method === "card" && !ref.cardId) return null;
  return { paymentMethod: method, ...ref };
}

/** The way saved on the bill, or null when it has none, or its card isn't one of the saved ones. */
export const savedPaidWith = (r: StoredRecurring, cards: StoredCard[]): PaidWith | null =>
  pickedPaidWith(cards, r.paymentMethod ?? null, r.cardId ?? null);

/** Whether to ask before logging a payment of this bill. */
export const mustAskPaidWith = (r: StoredRecurring, cards: StoredCard[] | undefined): boolean =>
  (cards ?? []).length > 0 && savedPaidWith(r, cards ?? []) === null;

/** The bill with this way of paying, replacing the one it had. */
export function withPaidWith(r: StoredRecurring, way: PaidWith): StoredRecurring {
  const { paymentMethod: _m, cardId: _c, cardLabel: _l, ...rest } = r;
  return { ...rest, ...way };
}

/** The account with the answer kept on the bill: a person's edit, so it's stamped. */
export const rememberPaidWith = (data: LocalFinancials, recurringId: string, way: PaidWith): LocalFinancials => ({
  ...data,
  recurring: (data.recurring ?? []).map((r) => (r.id === recurringId ? edited(withPaidWith(r, way)) : r)),
});

/** Every sentence here is a draft for the owner's word. */
export const PAID_WITH = {
  get label() { return t("Paid with"); },
  get hint() { return t("Each payment you log for this bill comes off this."); },
  get chooseCard() { return t("Choose a card, or add one."); },
  title: (bill: string) => t("How did you pay {bill}?", { bill }),
  get lead() { return t("The payment comes off what you choose. ESSA remembers it for this bill, and you can change it in Edit."); },
  get cancel() { return t("Not now"); },
};

const methodName = (m: PaymentMethod): string => (m === "cash" ? t("Cash") : m === "card" ? t("Card") : t("Other"));
/** "Cash", "Visa •••• 1234" or "Other". */
export const paidWithName = (way: PaidWith): string => way.cardLabel ?? methodName(way.paymentMethod);
/** What's said once a bill's payment is logged, and how it was paid when that was just answered. */
export const paymentLogged = (name: string, amount: string, way: PaidWith | null): string =>
  way === null ? t("Logged {name}, {amount}.", { name, amount })
    : way.paymentMethod === "cash" ? t("Logged {name}, {amount}, paid in cash.", { name, amount })
      : way.paymentMethod === "other" ? t("Logged {name}, {amount}, paid another way.", { name, amount })
        : t("Logged {name}, {amount}, paid with {card}.", { name, amount, card: paidWithName(way) });
