import { countedTransactions, historizedRecurringContribution, liveRateFor, paydayOf, rateOnFor, type LocalFinancials } from "./localData";
import { currentCycleKey, transactionsInCycle } from "./period";
import { spendingEffect } from "./spending";
import { listed } from "./phrases";
import { t } from "./words";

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

/** The line under this period's totals naming those currencies. */
export function leftOutLine(codes: readonly string[]): string {
  return codes.length === 1
    ? t("Some {code} amounts aren't counted this period, because {code} had no rate on their day. You can set one on the Currency screen.", { code: codes[0] })
    : t("Some {codes} amounts aren't counted this period, because those currencies had no rate on their day. You can set one on the Currency screen.", { codes: listed(codes) });
}
