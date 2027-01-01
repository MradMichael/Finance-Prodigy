// Minimum debt payments still due this cycle (docs/plans/debt-minimums-due.md), for the Payday plan, Can I afford it?,
// Left per day and the budget forecast. A debt has no due date, so its minimum is due once in each pay cycle. Reads only.
import {
  countedTransactions, derivedDebtBalance, inCurrencyOn, isRecurringActive, makeToUSDLive, paidOnDebt, paydayOf, roundMoney,
  type LocalFinancials, type StoredDebt, type StoredTransaction,
} from "./localData";
import { tiedToNothing } from "./alreadyLogged";
import { looksLikeCard } from "./cardBill";
import { orZero } from "./amount";
import { billHintKey } from "./billHints";
import { currentCycleKey, cycleBounds, transactionsInCycle } from "./period";

export interface DebtPaymentDue { id: string; name: string; amountUSD: number }
/** `bucket`: the budget paying it uses up, or null for neither (docs/plans/debts-in-forecast.md). */
export interface DebtMinimumDue extends DebtPaymentDue { bucket: "NEEDS" | "WANTS" | null }

/** A name as the bills compare them: trimmed, lower case, spaces collapsed, whatever the currency. */
const nameKey = (name: string) => billHintKey(name, "USD");
/** A payment on the debt: linked to it, or typed by hand under its name and linked to nothing. */
const pays = (t: StoredTransaction, d: StoredDebt): boolean =>
  t.debtId === d.id || (tiedToNothing(t) && nameKey(t.description) === nameKey(d.name));

/** The test for a payment typed by hand under a debt's name. */
export function typedDebtPayments(data: LocalFinancials): (t: StoredTransaction) => boolean {
  const names = new Set((data.debts ?? []).map((d) => nameKey(d.name)));
  return (t) => names.has(nameKey(t.description)) && tiedToNothing(t);
}

const loggedAt = (t: StoredTransaction) => `${t.date.slice(0, 10)} ${t.createdAt ?? ""}`;

/**
 * The budget a debt's next payment uses up: its last payment's type. With none yet, Needs, as Pay on a debt starts on; a
 * card has no such default (its bill may only move money), so neither.
 */
function usualBucket(d: StoredDebt, transactions: readonly StoredTransaction[]): DebtMinimumDue["bucket"] {
  let last: StoredTransaction | null = null;
  for (const t of transactions) {
    if (t.bucket !== "INCOME" && pays(t, d) && (last === null || loggedAt(t) > loggedAt(last))) last = t;
  }
  if (last === null) return looksLikeCard(d.name) ? null : "NEEDS";
  return last.bucket === "NEEDS" || last.bucket === "WANTS" ? last.bucket : null;
}

/**
 * Each debt's minimum, less what was paid on it in `now`'s cycle, and never more than what's owed.
 *
 * A payment is spending linked to the debt, or typed by hand under its name and linked to nothing. A transfer never comes
 * off what's left to spend, so taking it off here would show that money as free; the one that counts is a card's bill
 * (money out, linked to the debt: lib/cardBill.ts), since what was bought with the card already came off. A debt that's
 * also a recurring bill of the same name is left to that bill, which the screens already count, also when the bill's first
 * date is later this cycle.
 */
export function debtPaymentsDue(data: LocalFinancials, now: Date): DebtMinimumDue[] {
  const payday = paydayOf(data);
  const toUSD = makeToUSDLive(data);
  const payments = countedTransactions(transactionsInCycle(data.transactions ?? [], currentCycleKey(now, payday), payday))
    .filter((t) => t.bucket === "NEEDS" || t.bucket === "WANTS" || t.bucket === "SAVINGS" || (t.bucket === "TRANSFER" && t.debtId != null && t.amount < 0));
  const { end } = cycleBounds(currentCycleKey(now, payday), payday);
  const lastDay = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1, 12);
  const bills = new Set((data.recurring ?? []).filter((r) => isRecurringActive(r, now) || isRecurringActive(r, lastDay)).map((r) => nameKey(r.name)));
  const everyPayment = countedTransactions(data.transactions ?? []);
  const out: DebtMinimumDue[] = [];
  for (const d of data.debts ?? []) {
    if (!(orZero(d.minPayment) > 0) || bills.has(nameKey(d.name))) continue;
    const paid = payments
      .filter((t) => pays(t, d))
      .reduce((s, t) => s + inCurrencyOn(data, paidOnDebt(t), t.currency, d.currency, t.date), 0);
    const due = roundMoney(Math.min(orZero(d.minPayment) - paid, derivedDebtBalance(d, data.transactions ?? [], data)));
    if (due > 0) out.push({ id: d.id, name: d.name, amountUSD: toUSD(due, d.currency), bucket: usualBucket(d, everyPayment) });
  }
  return out;
}
