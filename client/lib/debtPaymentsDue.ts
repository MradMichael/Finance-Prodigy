// Minimum debt payments still due this cycle (docs/plans/debt-minimums-due.md), for the Payday plan and Can I afford it?.
// A debt has no due date, so its minimum is due once in each pay cycle. Reads only.
import {
  countedTransactions, derivedDebtBalance, inCurrencyOn, isRecurringActive, makeToUSDLive, paidOnDebt, paydayOf, roundMoney,
  type LocalFinancials,
} from "./localData";
import { tiedToNothing } from "./alreadyLogged";
import { orZero } from "./amount";
import { billHintKey } from "./billHints";
import { currentCycleKey, cycleBounds, transactionsInCycle } from "./period";

export interface DebtPaymentDue { id: string; name: string; amountUSD: number }

/** A name as the bills compare them: trimmed, lower case, spaces collapsed, whatever the currency. */
const nameKey = (name: string) => billHintKey(name, "USD");

/**
 * Each debt's minimum, less what was paid on it in `now`'s cycle, and never more than what's owed.
 *
 * A payment is spending linked to the debt, or typed by hand under its name and linked to nothing. A transfer never comes
 * off what's left to spend, so taking it off here would show that money as free; the one that counts is a card's bill
 * (money out, linked to the debt: lib/cardBill.ts), since what was bought with the card already came off. A debt that's
 * also a recurring bill of the same name is left to that bill, which the screens already count, also when the bill's first
 * date is later this cycle.
 */
export function debtPaymentsDue(data: LocalFinancials, now: Date): DebtPaymentDue[] {
  const payday = paydayOf(data);
  const toUSD = makeToUSDLive(data);
  const payments = countedTransactions(transactionsInCycle(data.transactions ?? [], currentCycleKey(now, payday), payday))
    .filter((t) => t.bucket === "NEEDS" || t.bucket === "WANTS" || t.bucket === "SAVINGS" || (t.bucket === "TRANSFER" && t.debtId != null && t.amount < 0));
  const { end } = cycleBounds(currentCycleKey(now, payday), payday);
  const lastDay = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1, 12);
  const bills = new Set((data.recurring ?? []).filter((r) => isRecurringActive(r, now) || isRecurringActive(r, lastDay)).map((r) => nameKey(r.name)));
  const out: DebtPaymentDue[] = [];
  for (const d of data.debts ?? []) {
    const key = nameKey(d.name);
    if (!(orZero(d.minPayment) > 0) || bills.has(key)) continue;
    const paid = payments
      .filter((t) => t.debtId === d.id || (tiedToNothing(t) && nameKey(t.description) === key))
      .reduce((s, t) => s + inCurrencyOn(data, paidOnDebt(t), t.currency, d.currency, t.date), 0);
    const due = roundMoney(Math.min(orZero(d.minPayment) - paid, derivedDebtBalance(d, data.transactions ?? [], data)));
    if (due > 0) out.push({ id: d.id, name: d.name, amountUSD: toUSD(due, d.currency) });
  }
  return out;
}
