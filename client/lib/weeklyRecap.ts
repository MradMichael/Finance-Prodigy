// Weekly recap (docs/plans/weekly-recap.md): last week's day-to-day spending against the usual week. Spending is Day by
// day's rule (lib/dailySpend.ts): Needs and Wants, live rows, each at its own day's rate, change-backs netted, debt
// payments and savings left out, planned categories kept apart. Derived on every call; nothing is stored.
import { isCounted, type LocalFinancials } from "./localData";
import { spendingEffect, categoryKey } from "./spending";
import { plannedSet } from "./plannedCategories";
import { usdOf } from "./dailySpend";

export interface WeeklyRecap {
  /** This week's Monday: what "Hide until next week" stores. */
  weekKey: string;
  /** Last week, Monday and Sunday. */
  from: string;
  to: string;
  /** Last week's day-to-day spending, in dollars. */
  spent: number;
  /** Last week's planned payments, kept apart. */
  planned: number;
  /** The usual week: the average of up to 8 earlier full weeks; null with fewer than 2. */
  usual: number | null;
  weeksCompared: number;
  /** spent minus usual; null with no usual week. */
  diff: number | null;
}

const MAX_WEEKS = 8;
const pad = (x: number) => String(x).padStart(2, "0");
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const mondayOf = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));

export function weeklyRecap(data: LocalFinancials, now: Date): WeeklyRecap | null {
  const thisMonday = mondayOf(now);
  const lastMonday = addDays(thisMonday, -7);
  const thisISO = isoOf(thisMonday), lastISO = isoOf(lastMonday);
  const planned = plannedSet(data);

  let firstEntry: string | null = null;
  const dayToDay = new Map<string, number>(); // cents, by week's Monday
  let plannedCents = 0;
  for (const t of data.transactions ?? []) {
    if (t.deletedAt != null || t.purgedAt != null) continue;
    const iso = t.date.slice(0, 10);
    if (firstEntry === null || iso < firstEntry) firstEntry = iso;
    if (iso >= thisISO || !isCounted(t) || t.debtId) continue;
    const e = spendingEffect(t);
    if (e == null || e.bucket === "SAVINGS") continue;
    const usd = usdOf(data, t, iso);
    if (usd === null) continue;
    const cents = usd * e.sign * 100;
    const [y, m, d] = iso.split("-").map(Number);
    const week = isoOf(mondayOf(new Date(y, m - 1, d)));
    if (planned.has(categoryKey(t.category))) { if (week === lastISO) plannedCents += cents; continue; }
    dayToDay.set(week, (dayToDay.get(week) ?? 0) + cents);
  }
  if (firstEntry === null || firstEntry > lastISO) return null;

  const earlier: number[] = [];
  for (let k = 1; k <= MAX_WEEKS; k++) {
    const monday = isoOf(addDays(lastMonday, -7 * k));
    if (monday < firstEntry) break;
    earlier.push(Math.round(dayToDay.get(monday) ?? 0));
  }
  const spent = Math.round(dayToDay.get(lastISO) ?? 0) / 100;
  const usual = earlier.length >= 2 ? Math.round(earlier.reduce((s, c) => s + c, 0) / earlier.length) / 100 : null;
  return {
    weekKey: thisISO, from: lastISO, to: isoOf(addDays(lastMonday, 6)),
    spent, planned: Math.round(plannedCents) / 100,
    usual, weeksCompared: earlier.length,
    diff: usual === null ? null : Math.round((spent - usual) * 100) / 100,
  };
}
