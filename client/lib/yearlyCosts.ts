// Yearly costs set aside (owner, 21 Dec 2026: "Build everything till the end"; plan docs/plans/yearly-set-aside.md).
// Recurring bills that come every few months or once a year, spread over the months between them. Reads only.
import type { LocalFinancials, RecurringFrequency, Currency } from "./localData";
import { nextOccurrence, goalProgress, makeToUSDLive, roundMoney } from "./localData";
import { todayCalendarDay } from "./calendarDay";
import { isMissing } from "./amount";

/** The months one payment covers, for the frequencies this screen lists. */
export const MONTHS_COVERED: Partial<Record<RecurringFrequency, number>> = {
  every2months: 2,
  quarterly: 3,
  biannually: 6,
  yearly: 12,
};

export interface YearlyCostRow {
  id: string;
  name: string;
  emoji: string;
  /** In the bill's own currency. */
  amount: number;
  currency: Currency;
  amountUSD: number;
  frequency: RecurringFrequency;
  monthsCovered: number;
  /** The next due day, YYYY-MM-DD (Recurring's own nextOccurrence). */
  nextDue: string;
  /** Whole months to the next due day, rounded up, at least 1. */
  monthsLeft: number;
  /** The amount over the months it covers, in dollars. */
  spreadOut: number;
  /** What's still to put aside (the amount less what its goal holds), over the months left, in dollars. */
  readyPerMonth: number;
  /** The goal saving for this payment (its name and next due date), when there is one. */
  goal: { id: string; savedUSD: number; pct: number } | null;
}

const DAY_MS = 86_400_000;
const AVG_MONTH_DAYS = 365.25 / 12;
const localISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysBetween = (fromISO: string, toISO: string) => Math.round((Date.parse(`${toISO}T00:00:00Z`) - Date.parse(`${fromISO}T00:00:00Z`)) / DAY_MS);

export function yearlyCosts(data: LocalFinancials, now: Date): { rows: YearlyCostRow[]; monthlyTotal: number; notCounted: string[] } {
  const toUSD = makeToUSDLive(data);
  const todayISO = localISO(now);
  const rows: YearlyCostRow[] = [];
  const notCounted: string[] = [];

  for (const r of data.recurring ?? []) {
    const monthsCovered = MONTHS_COVERED[r.frequency];
    if (!monthsCovered || r.bucket === "SAVINGS") continue;
    const next = nextOccurrence(r, todayCalendarDay(now));
    if (!next) continue; // ended (end date or total paid); a bill not started yet still counts its first payment
    if (isMissing(r.amount) || !(r.amount! > 0)) { notCounted.push(r.name); continue; }
    const amountUSD = toUSD(r.amount!, r.currency);
    if (!(amountUSD > 0)) { notCounted.push(r.name); continue; } // another currency with no rate
    const nextDue = next.toISOString().slice(0, 10); // occurrences are built at UTC midnight
    const monthsLeft = Math.max(1, Math.ceil(daysBetween(todayISO, nextDue) / AVG_MONTH_DAYS));

    const g = (data.goals ?? []).find((x) => x.name === r.name && x.targetDate === nextDue && !x.achievedAt && !x.pausedAt);
    let goal: YearlyCostRow["goal"] = null;
    let saved = 0;
    if (g) {
      saved = Math.max(0, toUSD(goalProgress(g, data), g.currency));
      goal = { id: g.id, savedUSD: roundMoney(saved), pct: Math.min(100, Math.round((saved / amountUSD) * 100)) };
    }
    rows.push({
      id: r.id, name: r.name, emoji: r.emoji, amount: r.amount!, currency: r.currency, amountUSD: roundMoney(amountUSD),
      frequency: r.frequency, monthsCovered, nextDue, monthsLeft,
      spreadOut: roundMoney(amountUSD / monthsCovered),
      readyPerMonth: roundMoney(Math.max(0, amountUSD - saved) / monthsLeft),
      goal,
    });
  }

  rows.sort((a, b) => a.nextDue.localeCompare(b.nextDue) || a.name.localeCompare(b.name));
  const monthlyTotal = roundMoney(rows.reduce((s, x) => s + x.amountUSD / x.monthsCovered, 0));
  return { rows, monthlyTotal, notCounted };
}
