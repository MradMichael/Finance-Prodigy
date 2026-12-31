// Which entries are bills, not day-to-day spending (docs/plans/bills-not-daily.md): a bill is paid once, so the budget
// forecast counts it once. Reads only.
import type { LocalFinancials, StoredTransaction } from "./localData";
import { billHintKey, billHints } from "./billHints";
import { categoryKey } from "./spending";
import { plannedSet } from "./plannedCategories";
import { typedDebtPayments } from "./debtPaymentsDue";

/** Categories paid by the month or the year, whoever types them in. */
export const PAID_BY_THE_MONTH: ReadonlySet<string> = new Set(["rent", "utilities", "insurance", "subscriptions", "education"]);

/**
 * The test for one account, as of `todayISO`: true for a payment tied to a recurring bill or a debt, one typed by hand under
 * a recurring bill's or a debt's name or about once a month, and one in a category paid by the month or marked as planned.
 */
export function billPayments(data: LocalFinancials, todayISO: string): (t: StoredTransaction) => boolean {
  const names = new Set([
    ...(data.recurring ?? []).map((r) => billHintKey(r.name, r.currency)),
    ...billHints(data, todayISO).map((h) => h.key),
  ]);
  const planned = plannedSet(data);
  const typedForDebt = typedDebtPayments(data);
  return (t) => {
    if (t.recurringId || t.extraForRecurringId || t.debtId) return true;
    const category = categoryKey(t.category);
    return PAID_BY_THE_MONTH.has(category) || planned.has(category) || names.has(billHintKey(t.description, t.currency)) || typedForDebt(t);
  };
}
