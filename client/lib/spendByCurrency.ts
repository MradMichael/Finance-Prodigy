import { activeTransactions, historizedRecurringContribution, liveRateFor, type LocalFinancials } from "./localData";
import { isInCycle, type CycleKey, type Payday } from "./period";
import { spendingEffect, totalSpent } from "./spending";

/**
 * 9-N phase 4b: "Spend by currency" on the Currency screen. This cycle's spending (the shared rule: lib/spending.ts) and
 * active recurring items, each currency in its own units, as the screen counted dollars and lira. Each other currency
 * spent in, in the order first met, also in dollars at today's rate; one with no rate is left out, as holdings leave it.
 */
export function computeSpendByCurrency(data: LocalFinancials, ym: CycleKey, now: Date, startDay: Payday): { usd: number; lbp: number; others: { code: string; native: number; usd: number }[] } {
  const monthTx = activeTransactions(data.transactions).filter((t) => isInCycle(t.date, ym, startDay));
  const recurring = data.recurring ?? [];
  const spentIn = (code: string) => totalSpent(monthTx.filter((t) => (t.currency ?? "USD") === code), (t) => t.amount)
    + recurring.filter((r) => (r.currency ?? "USD") === code).reduce((s, r) => s + historizedRecurringContribution(r, ym, now, startDay), 0);
  const codes: string[] = [];
  for (const c of [...monthTx.filter((t) => spendingEffect(t)), ...recurring].map((x) => x.currency ?? "USD")) {
    if (c !== "USD" && c !== "LBP" && !codes.includes(c)) codes.push(c);
  }
  const others = codes.flatMap((code) => {
    const live = liveRateFor(data, code);
    const native = spentIn(code);
    if (live === null || native === 0) return [];
    return [{ code, native, usd: native / live }];
  });
  return { usd: spentIn("USD"), lbp: spentIn("LBP"), others };
}
