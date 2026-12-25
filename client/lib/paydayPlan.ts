// Payday plan (owner, 22 Dec 2026: "Build Payday plan"; plan docs/plans/payday-plan.md).
// Where this cycle's salary goes: bills still due, still to save, and what's left to spend a day. Reads only.
import { roundMoney } from "./localData";

/** The days Home shows the plan, from payday. */
export const PAYDAY_PLAN_DAYS = 7;

/** One payment of a bill: a weekly bill gives one for each date, all with its id. */
export interface PaydayPlanBill { id: string; name: string; amountUSD: number; dueDate: string }

/** A bill as the plan names it: once, with how many of its payments are still due. */
export interface PaydayPlanNamed { name: string; times: number }

export interface PaydayPlanInputs {
  /** This cycle's income, in dollars. */
  income: number;
  /** Needs and Wants this cycle so far. */
  spentSoFar: number;
  /** Budget's savings target for the cycle. */
  savingsTarget: number;
  /** Saved this cycle so far. */
  savedSoFar: number;
  /** Recurring bills dated before the next payday, overdue ones included, in dollars. */
  bills: readonly PaydayPlanBill[];
  /** 0 on payday. */
  dayOfCycle: number;
  /** Days left in the cycle, today included. */
  daysLeft: number;
}

export interface PaydayPlan {
  show: boolean;
  income: number;
  spentSoFar: number;
  billsStillDue: number;
  /** The first three bills, soonest first. */
  billsNamed: PaydayPlanNamed[];
  /** How many more bills there are (bills, not dates). */
  billsMore: number;
  stillToSave: number;
  leftToSpend: number;
  /** Left to spend over the days left; null when nothing is left. */
  perDay: number | null;
  /** How far the plan goes past the salary (0 when it doesn't). */
  short: number;
}

export function paydayPlan(i: PaydayPlanInputs): PaydayPlan {
  const bills = [...i.bills].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const named = new Map<string, PaydayPlanNamed>();
  for (const b of bills) {
    const seen = named.get(b.id);
    if (seen) seen.times += 1; else named.set(b.id, { name: b.name, times: 1 });
  }
  const billsStillDue = roundMoney(bills.reduce((s, b) => s + b.amountUSD, 0));
  const stillToSave = roundMoney(Math.max(0, i.savingsTarget - i.savedSoFar));
  const leftToSpend = roundMoney(i.income - i.spentSoFar - billsStillDue - stillToSave);
  const days = Math.max(1, i.daysLeft);
  return {
    show: i.income > 0 && i.dayOfCycle >= 0 && i.dayOfCycle < PAYDAY_PLAN_DAYS,
    income: roundMoney(i.income),
    spentSoFar: roundMoney(i.spentSoFar),
    billsStillDue,
    billsNamed: [...named.values()].slice(0, 3),
    billsMore: Math.max(0, named.size - 3),
    stillToSave,
    leftToSpend,
    perDay: leftToSpend > 0 ? roundMoney(leftToSpend / days) : null,
    short: leftToSpend < 0 ? roundMoney(-leftToSpend) : 0,
  };
}
