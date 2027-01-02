// Your prices over time (docs/plans/prices-over-time.md): what each usual category costs a period, the first three of
// the last 12 finished periods against the latest three. Spending is "Your usual month"'s rule (lib/usualMonth.ts):
// Needs and Wants by category, live rows, each at its own day's rate, change-backs netted. A period counts only with
// at least one live entry. Derived on every call; nothing is stored.
import { paydayOf, makeToUSDOn, categoryLabel, roundMoney, isCounted, type CountedTransaction, type LocalFinancials, type StoredTransaction } from "./localData";
import { paydayToday, transactionsInCycle, currentCycleKey, periodBefore, periodNoun } from "./period";
import { spendingEffect, spentByCategory } from "./spending";
import { money } from "../components/screens/shared";
import { t } from "./words";
import { percent } from "./figures";

const PERIODS = 12;
const MIN_PERIODS = 4;
const EDGE = 3;
const MAX_ROWS = 6;
const SAME_PCT = 5;

export interface PriceRow {
  key: string;
  label: string;
  /** The average of the first three counted periods, in dollars. */
  from: number;
  /** The average of the latest three. */
  to: number;
  /** The change in whole percent; null when "from" is zero. */
  pct: number | null;
  /** Each counted period's spending, oldest first (for the bars). */
  values: number[];
}
export interface PricesOverTime { ready: boolean; noun: string; nounPlural: string; periods: number; rows: PriceRow[] }

export const PRICES_TEXT = {
  get heading() { return t("Your prices over time"); },
  lead: (noun: string, n: number) => (noun === "month" ? t("What your usual categories cost a month: your first three months against your latest three, out of the last {n}.", { n }) : t("What your usual categories cost a cycle: your first three cycles against your latest three, out of the last {n}.", { n })),
  empty: (noun: string) => (noun === "month" ? t("Shows once you have four finished months with entries.") : t("Shows once you have four finished cycles with entries.")),
  get none() { return t("No category shows up in most of them yet."); },
};

const live = (rows: readonly StoredTransaction[]) => rows.filter((t): t is CountedTransaction => t.deletedAt == null && t.purgedAt == null && isCounted(t));
const uncategorized = (key: string) => !key || key === "uncategorized";
const avg = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

export function pricesOverTime(data: LocalFinancials, now: Date): PricesOverTime {
  const startDay = paydayOf(data);
  const noun = periodNoun(paydayToday(startDay));
  const nounPlural = `${noun}s`;
  const list = data.transactions ?? [];
  const toUSDOn = makeToUSDOn(data);
  const usd = (t: CountedTransaction) => toUSDOn(t.amount, t.currency, t.date);
  const current = currentCycleKey(now, startDay);

  const counted: Map<string, number>[] = [];
  for (let i = PERIODS; i >= 1; i--) {
    const rows = live(transactionsInCycle(list, periodBefore(current, startDay, i), startDay));
    if (rows.length === 0) continue;
    const spent = rows.filter((t) => { const e = spendingEffect(t); return e != null && e.bucket !== "SAVINGS"; });
    counted.push(spentByCategory(spent, usd));
  }
  const periods = counted.length;
  if (periods < MIN_PERIODS) return { ready: false, noun, nounPlural, periods, rows: [] };

  const keys = new Set(counted.flatMap((p) => [...p.keys()]));
  const rows: PriceRow[] = [];
  for (const key of keys) {
    if (uncategorized(key)) continue;
    const values = counted.map((p) => p.get(key) ?? 0);
    if (values.filter((v) => v > 0).length * 4 < periods * 3) continue;
    const from = roundMoney(avg(values.slice(0, EDGE)));
    const to = roundMoney(avg(values.slice(-EDGE)));
    rows.push({ key, label: categoryLabel(key, data.customCategories), from, to, pct: from > 0 ? Math.round(((to - from) / from) * 100) : null, values: values.map(roundMoney) });
  }
  rows.sort((a, b) => b.to - a.to || a.label.localeCompare(b.label));
  return { ready: true, noun, nounPlural, periods, rows: rows.slice(0, MAX_ROWS) };
}

/** "Groceries: from $100 to $130 a month, up 30%." */
export function priceSentence(r: PriceRow, noun: string): string {
  const its = { name: r.label, from: money(r.from), to: money(r.to) };
  if (r.pct === null) return noun === "month" ? t("{name}: from {from} to {to} a month.", its) : t("{name}: from {from} to {to} a cycle.", its);
  const change = Math.abs(r.pct) < SAME_PCT ? t("about the same") : r.pct > 0 ? t("up {percent}", { percent: percent(r.pct) }) : t("down {percent}", { percent: percent(-r.pct) });
  return noun === "month" ? t("{name}: from {from} to {to} a month, {change}.", { ...its, change }) : t("{name}: from {from} to {to} a cycle, {change}.", { ...its, change });
}
