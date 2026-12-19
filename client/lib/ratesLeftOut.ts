import { countedTransactions, historizedRecurringContribution, liveRateFor, paydayOf, rateOnFor, type LocalFinancials } from "./localData";
import { currentCycleKey, transactionsInCycle } from "./period";
import { spendingEffect } from "./spending";

const hasOwnRule = (code: string | undefined) => !code || code === "USD" || code === "LBP";

/**
 * The currencies that leave something out of this period's totals because they have no rate: an entry counts at the
 * rate on its own day, a bill at today's rate (as computeDashboard prices them), and one with no rate counts as $0.
 * Dollars and lira always have one. Each currency once, in the order first met.
 */
export function currenciesLeftOut(data: LocalFinancials, now: Date): string[] {
  const startDay = paydayOf(data);
  const key = currentCycleKey(now, startDay);
  const out: string[] = [];
  const add = (code: string) => { if (!out.includes(code)) out.push(code); };
  for (const t of countedTransactions(transactionsInCycle(data.transactions ?? [], key, startDay))) {
    if (hasOwnRule(t.currency)) continue;
    if (spendingEffect(t) === null && t.bucket !== "INCOME") continue;
    if (rateOnFor(data, t.currency!, t.date) === null) add(t.currency!);
  }
  for (const r of data.recurring ?? []) {
    if (hasOwnRule(r.currency)) continue;
    if (historizedRecurringContribution(r, key, now, startDay) <= 0) continue;
    if (liveRateFor(data, r.currency!) === null) add(r.currency!);
  }
  return out;
}

const listOf = (codes: readonly string[]) =>
  codes.length <= 1 ? codes.join("") : `${codes.slice(0, -1).join(", ")} and ${codes[codes.length - 1]}`;

/** The line under this period's totals naming those currencies. */
export function leftOutLine(codes: readonly string[]): string {
  const which = codes.length === 1 ? codes[0] : "those currencies";
  return `Some ${listOf(codes)} amounts aren't counted this period, because ${which} had no rate on their day. You can set one on the Currency screen.`;
}
