// Plan D (approved by the owner, 2026-12-11: "as recommended, 'the month' is the budget period; changing the planned
// categories re-splits the bars but never the totals"). The page he asked for: the whole period and what he spends
// each day in US dollars, to see the trend, with payments like university fees kept apart. Derived on every call;
// the only thing stored is which categories are planned (lib/plannedCategories.ts). The money rule:
// - spending is the shared rule (`spendingEffect`): Needs and Wants, a change-back netted in its own category.
//   Savings, income, transfers and debt payments (a row with a debt) are not spending here. Live rows only;
// - each row at its own day's rate (plan J). A row in a currency with no rate that day is left out and named,
//   never priced at a guess;
// - a row in a planned category goes in `planned`, every other one in `dayToDay`. Each day is rounded to the cent
//   per figure and the total is their sum, so day-to-day + planned = total, every day and for the period;
// - the 7-day average is of the bars as shown (day-to-day, or both with planned payments included), over the 7 days
//   ending that day, reaching into the period before; never before the account's first entry (fewer days then);
//   none for a day still to come;
// - the pace line: this period's income (the salary and its Income entries, as on every other screen:
//   docs/plans/left-per-day-gifts.md) x (Needs % + Wants %), its budget for spending, spread evenly over its days;
//   beside it, the running total of all spending. No income, no pace;
// - "the month" is the budget period by the payday log (TODO 171), and each row keeps its day's rate, so a later
//   payday or rate change moves no past period.
// The calendar (owner, 2026-12-14, "Build it" on the mockup): one square per day of the period, weeks from Monday,
// each with that day's total (planned payments included, marked); a square is shaded darker when the day passed the
// daily budget (the period's budget over its days). Each day lists its entries for the day you tap. "Left per day"
// is the budget left over the days left, today included; it counts every row in the period, a row dated ahead too, and
// takes off debt payments and what's still to pay before payday (docs/plans/left-per-day-bills.md).
import {
  paydayOf, rateOn, toUSDOn, categoryLabel, isCounted, incomeForCycle, budgetPctForMonth, floorCustomSplit, roundMoney, BUDGET_RULES,
  type CountedTransaction, type LocalFinancials, type StoredTransaction,
} from "./localData";
import { cycleBounds, cycleLabel, currentCycleKey, paydayToday, periodNoun, type CycleKey } from "./period";
import { spendingEffect, categoryKey } from "./spending";
import { plannedSet } from "./plannedCategories";
import { billsThisCycle } from "./billsBeforePayday";
import { debtPaymentsDue } from "./debtPaymentsDue";
import { apart, currentLanguage, t } from "./words";
import { dollars } from "./figures";

export interface PlannedItem { iso: string; label: string; category: string; amount: number }
/** One spending entry of a day, in dollars; a change-back is negative. */
export interface DayEntry { label: string; category: string; amount: number; planned: boolean }
export interface DayRow {
  iso: string;
  dayToDay: number;
  planned: number;
  total: number;
  /** The 7-day average of the bars as shown; null for a day still to come. */
  average7: number | null;
  /** The running total of all spending to this day; null for a day still to come. */
  cumulative: number | null;
  /** The budget's pace to this day; null for a day still to come, or with no income. */
  pace: number | null;
  future: boolean;
  plannedItems: PlannedItem[];
  /** Every spending entry of the day, in the order they were added. */
  entries: DayEntry[];
}
export interface LeftOutRow { description: string; currency: string; iso: string }
export interface DailySpend {
  key: CycleKey;
  label: string;
  noun: string;
  current: boolean;
  days: DayRow[];
  dayToDay: number;
  planned: number;
  total: number;
  /** This period's budget for spending ((salary + Income entries) x (Needs + Wants)); null with no income. */
  budget: number | null;
  /** Debt payments logged in Needs or Wants this period: in no day's total, but out of the same budget. */
  debtsPaid: number;
  /** Needs and Wants bills still to pay before payday, and how many of those payments are overdue; 0 for a past period. */
  billsDue: number;
  billsOverdue: number;
  /** Debt minimums still to pay this period; 0 for a past one. */
  debtsDue: number;
  plannedItems: PlannedItem[];
  leftOut: LeftOutRow[];
  notCounted: number;
}

/** Every sentence the page shows. Drafted, waiting for the owner. */
export const DAILY_TEXT = {
  get heading() { return t("Day by day"); },
  lead: (noun: string) => (noun === "month" ? t("What you spent each day this month, in US dollars.") : t("What you spent each day this cycle, in US dollars.")),
  earlier: (noun: string) => (noun === "month" ? t("Earlier month") : t("Earlier cycle")),
  later: (noun: string) => (noun === "month" ? t("Later month") : t("Later cycle")),
  get plannedHeading() { return t("Planned payments"); },
  plannedNone: (noun: string) => (noun === "month" ? t("No planned payments this month.") : t("No planned payments this cycle.")),
  get choose() { return t("Which categories are planned payments?"); },
  get chooseLead() { return t("Big payments you plan for, like rent or university fees, are kept apart so they don't hide the trend. Totals stay the same."); },
  get notCounted() { return t("Savings, income, transfers and debt payments aren't counted as spending here."); },
  leftOut: (list: string) => t("Left out, with no rate on its day: {list}.", { list }),
  get spentSoFar() { return t("Spent so far"); },
  get spent() { return t("Spent"); },
  get leftPerDay() { return t("Left per day"); },
  get budget() { return t("Budget"); },
  get noBudget() { return t("Add your salary in Setup"); },
  get overBudget() { return t("Over budget"); },
  get dueOverBudget() { return t("What's still to pay goes past your budget"); },
  takenOff: (bills: string | null, debts: string | null) =>
    bills && debts ? t("After {bills} of bills still due and {debts} of debt payments.", { bills, debts })
      : bills ? t("After {bills} of bills still due.", { bills }) : t("After {debts} of debt payments.", { debts: debts ?? "" }),
  forPlan: (amount: string) => t("{amount} is still for your year plan.", { amount }),
  get weekdays() { return [t("Mon"), t("Tue"), t("Wed"), t("Thu"), t("Fri"), t("Sat"), t("Sun")]; },
  get calendar() { return t("Calendar"); },
  get legend() { return t("Darker: more than your daily budget. Dot: a planned payment."); },
  get dayDetails() { return t("Day details"); },
  get planned() { return t("planned"); },
  get plannedNote() { return t("a planned payment"); },
  get nothingSpent() { return t("Nothing spent this day."); },
  get tapADay() { return t("Tap a day to see what you spent."); },
  get chooseButton() { return t("Choose planned categories"); },
};

const DAY_MS = 24 * 60 * 60 * 1000;
const pad = (x: number) => String(x).padStart(2, "0");
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const toMoney = (c: number) => c / 100;
const live = (t: StoredTransaction): t is CountedTransaction => t.deletedAt == null && t.purgedAt == null && isCounted(t);

/** A row's dollars at its own day's rate; null when its currency has no rate that day. */
export function usdOf(data: LocalFinancials, t: CountedTransaction, iso: string): number | null {
  if (t.currency === "LBP") return t.amount / rateOn(data, iso);
  return toUSDOn(data, t.amount, t.currency, iso);
}

/** `oneTime`: the period's Income entries, in dollars. */
function budgetOf(data: LocalFinancials, key: CycleKey, oneTime: number): number | null {
  const income = incomeForCycle(data.incomeHistory, key, data.income) + oneTime;
  if (!(income > 0)) return null;
  const ruleKey = data.budgetRule ?? "50-30-20";
  const rule = BUDGET_RULES[ruleKey];
  const now = ruleKey === "custom"
    ? floorCustomSplit(data.budgetCustomNeeds ?? 50, data.budgetCustomWants ?? 30)
    : { needs: rule.needs, wants: rule.wants, savings: rule.savings };
  const pct = budgetPctForMonth(data.budgetRuleHistory, key, now);
  return Math.round(income * (pct.needs + pct.wants)) / 100;
}

/** `opts.budget`: this cycle's budget for spending when a year plan sets it (lib/yearPlanFollowed.ts); earlier cycles keep the Budget's. */
export function dailySpend(data: LocalFinancials, key: CycleKey, now: Date, opts: { includePlanned?: boolean; budget?: number } = {}): DailySpend {
  const payday = paydayOf(data);
  const { start, end } = cycleBounds(key, payday);
  const daysInPeriod = Math.round((new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime() - start.getTime()) / DAY_MS);
  const isos = Array.from({ length: daysInPeriod }, (_, i) => isoOf(addDays(start, i)));
  const firstISO = isos[0], endISO = isoOf(end), windowISO = isoOf(addDays(start, -6));
  const todayISO = isoOf(now);
  const planned = plannedSet(data);

  // Per day, in cents before rounding: day-to-day and planned.
  const dtd = new Map<string, number>(), pl = new Map<string, number>();
  const items = new Map<string, PlannedItem[]>();
  const entries = new Map<string, DayEntry[]>();
  const leftOut: LeftOutRow[] = [];
  let notCounted = 0;
  let debtsPaid = 0, oneTimeIncome = 0;
  let firstEntry: string | null = null;
  for (const t of data.transactions ?? []) {
    const iso = t.date.slice(0, 10);
    if (t.deletedAt != null || t.purgedAt != null) continue;
    if (firstEntry === null || iso < firstEntry) firstEntry = iso;
    if (iso < windowISO || iso >= endISO) continue;
    if (!live(t)) { if (iso >= firstISO) notCounted++; continue; }
    const nameLeftOut = () => { if (iso >= firstISO) leftOut.push({ description: t.description, currency: t.currency ?? "USD", iso }); };
    if (t.bucket === "INCOME") {
      const usd = usdOf(data, t, iso);
      if (usd === null) nameLeftOut();
      else if (iso >= firstISO) oneTimeIncome += usd;
      continue;
    }
    const e = spendingEffect(t);
    if (e == null || e.bucket === "SAVINGS") continue;
    const usd = usdOf(data, t, iso);
    if (t.debtId) { if (iso >= firstISO) debtsPaid += (usd ?? 0) * 100; continue; }
    if (usd === null) { nameLeftOut(); continue; }
    const value = usd * e.sign * 100;
    const cat = categoryKey(t.category);
    const target = planned.has(cat) ? pl : dtd;
    target.set(iso, (target.get(iso) ?? 0) + value);
    if (iso >= firstISO) {
      const category = categoryLabel(cat, data.customCategories);
      const label = (t.description ?? "").trim() || category;
      const amount = toMoney(Math.round(value));
      const isPlanned = planned.has(cat);
      entries.set(iso, [...(entries.get(iso) ?? []), { label, category, amount, planned: isPlanned }]);
      if (isPlanned) items.set(iso, [...(items.get(iso) ?? []), { iso, label, category, amount }]);
    }
  }

  const centsOn = (iso: string) => {
    const d = Math.round(dtd.get(iso) ?? 0), p = Math.round(pl.get(iso) ?? 0);
    return { d, p, bar: opts.includePlanned ? d + p : d };
  };
  const current = key === currentCycleKey(now, payday);
  const budget = current && opts.budget !== undefined ? opts.budget : budgetOf(data, key, oneTimeIncome);
  const bills = current ? billsThisCycle(data, now).filter((b) => b.bucket !== "SAVINGS") : [];
  const debts = current ? debtPaymentsDue(data, now) : [];
  let running = 0, sumD = 0, sumP = 0;
  const days: DayRow[] = isos.map((iso, i) => {
    const { d, p } = centsOn(iso);
    sumD += d; sumP += p; running += d + p;
    const future = iso > todayISO;
    let average7: number | null = null;
    if (!future && firstEntry !== null && firstEntry <= iso) {
      let sum = 0, count = 0;
      for (let k = 6; k >= 0; k--) {
        const back = isoOf(addDays(start, i - k));
        if (back < firstEntry) continue;
        sum += centsOn(back).bar; count++;
      }
      average7 = Math.round(sum / count) / 100;
    }
    return {
      iso, future,
      dayToDay: toMoney(d), planned: toMoney(p), total: toMoney(d + p),
      average7,
      cumulative: future ? null : toMoney(running),
      pace: future || budget === null ? null : Math.round((budget * 100 * (i + 1)) / daysInPeriod) / 100,
      plannedItems: items.get(iso) ?? [],
      entries: entries.get(iso) ?? [],
    };
  });

  return {
    key,
    label: cycleLabel(key, payday),
    noun: periodNoun(paydayToday(payday, now)),
    current,
    days,
    dayToDay: toMoney(sumD), planned: toMoney(sumP), total: toMoney(sumD + sumP),
    budget,
    debtsPaid: toMoney(Math.round(debtsPaid)),
    billsDue: roundMoney(bills.reduce((s, b) => s + b.amountUSD, 0)),
    billsOverdue: bills.filter((b) => b.overdue).length,
    debtsDue: roundMoney(debts.reduce((s, d) => s + d.amountUSD, 0)),
    plannedItems: days.flatMap((x) => x.plannedItems),
    leftOut,
    notCounted,
  };
}

export interface CalendarCell {
  iso: string;
  day: number;
  /** The day's total; null for a day still to come. */
  amount: number | null;
  future: boolean;
  today: boolean;
  planned: boolean;
  /** 0: nothing spent or still to come; 1: up to the daily budget (any spending with no income); 2: more than it. */
  level: 0 | 1 | 2;
}

/** The period as calendar squares, weeks from Monday: `blanks` empty squares before its first day. */
export function calendarOf(r: DailySpend, now: Date): { blanks: number; cells: CalendarCell[] } {
  const todayISO = isoOf(now);
  const perDay = r.budget === null || r.days.length === 0 ? null : r.budget / r.days.length;
  const first = r.days[0] ? new Date(`${r.days[0].iso}T00:00:00`) : now;
  return {
    blanks: (first.getDay() + 6) % 7,
    cells: r.days.map((d) => {
      const level: 0 | 1 | 2 = d.future || d.total <= 0 ? 0 : perDay !== null && d.total > perDay ? 2 : 1;
      return {
        iso: d.iso,
        day: Number(d.iso.slice(8, 10)),
        amount: d.future ? null : d.total,
        future: d.future,
        today: d.iso === todayISO,
        planned: d.plannedItems.length > 0,
        level,
      };
    }),
  };
}

/**
 * The budget left, less debt payments and what's still to pay before payday, over the days left in this period, today
 * included; null for a past period or with no income.
 */
export function leftPerDay(r: DailySpend, now: Date): number | null {
  if (!r.current || r.budget === null) return null;
  const i = r.days.findIndex((d) => d.iso === isoOf(now));
  if (i < 0) return null;
  return roundMoney((r.budget - r.total - r.debtsPaid - r.billsDue - r.debtsDue) / (r.days.length - i));
}

/** A day's total short enough for its square on a phone: whole dollars under $1,000, then $1.3k, then $12k. */
export function shortMoney(n: number): string {
  const whole = Math.round(n);
  const sign = whole < 0 ? "-" : "";
  const a = Math.abs(whole);
  if (a < 1000) return dollars(whole);
  const k = a / 1000;
  const shown = k < 10 ? String(Math.round(k * 10) / 10) : String(Math.round(k));
  return currentLanguage() === "fr" ? `${sign}${shown.replace(".", ",")}\u00a0k$` : apart(`${sign}$${shown}k`);
}
