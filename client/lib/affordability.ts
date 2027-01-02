// Can I afford it? (owner, 21 Dec 2026: "Build everything till the end"; plan docs/plans/can-i-afford-it.md).
// Pure figures for the screen's one sentence: nothing here reads or writes stored data. Every amount is in dollars.

import { roundMoney, makeToUSDLive, paydayOf, type LocalFinancials } from "./localData";
import { monthSummary, type DashboardPayload } from "./computeDashboard";
import { currentCycleKey, cycleBounds } from "./period";
import { billsBeforePayday } from "./billsBeforePayday";
import { debtPaymentsDue } from "./debtPaymentsDue";
import { calendarDayOf } from "./calendarDay";
import { followedPlan } from "./yearPlanFollowed";

export type AffordKind = "once" | "monthly";

export interface AffordInputs {
  /** The price, in dollars (a lira price converted by the caller at the current rate). */
  priceUSD: number;
  kind: AffordKind;
  /** Monthly income (Setup); 0 when none is set. */
  income: number;
  /** This cycle's income minus spending and saving (monthSummary's `left`); negative when they went past it. */
  leftThisCycle: number;
  /** Recurring bills still due before this cycle ends, overdue ones included (billsDueBefore). */
  billsStillDue: number;
  /** How many of those bill payments are overdue (docs/plans/every-unpaid-date.md). */
  billsOverdue?: number;
  /** Minimum debt payments still due this cycle (docs/plans/debt-minimums-due.md). */
  debtsStillDue: number;
  /** What goes to savings each month (Budget's savings target). */
  monthlySavings: number;
  /** A usual month's income minus spending and saving (usualMonthLeft). */
  usualMonthLeft: number;
  /** True when usualMonthLeft is this cycle's figure, no cycle having finished yet. */
  usualFromThisCycle: boolean;
  safetyNet: { balance: number; targetAmount: number; targetMonths: number };
  /** Goals still being saved for (not paused, not reached, not missing a figure). */
  goalsActive: number;
  /** The figures are the year plan's: what it still puts away is off this cycle, and a usual month is its average one. */
  fromYearPlan?: boolean;
}

export type AffordVerdict =
  | "no_income" | "no_price"
  // one payment
  | "fits" | "save_first" | "no_plan"
  // every month ("fits" too)
  | "save_less" | "doesnt_fit";

export interface AffordResult {
  verdict: AffordVerdict;
  /** One payment: what's free this cycle (left minus the bills and debt payments still due), signed. Every month: the usual month's left-over. */
  free: number;
  /** What's left after the price, when it fits (0 otherwise). */
  leftAfter: number;
  /** How much the price goes past what's free (0 when it fits). */
  shortBy: number;
  /** One payment: months of your monthly savings to put aside what you're short by; null when nothing is saved each month. */
  monthsToSave: number | null;
  /** One payment: saving for it first moves goals back (there are goals and a months figure). */
  goalsMoveBack: boolean;
  /** One payment with a safety net target: months of essentials it covers now and after the price, and whether it holds the price. */
  safetyNet: { monthsNow: number; monthsAfter: number; holdsIt: boolean } | null;
  /** Every month: what's left to save each month after the price, when it fits only by saving less. */
  savingsAfter: number | null;
  /** Every month: the gap still left after saving nothing at all. */
  shortAfterSavings: number | null;
  /** Every month: the price times 12. */
  perYear: number;
  /** Every month: the price as a whole percent of income; null with no income. */
  shareOfIncomePct: number | null;
}

const cents = roundMoney;
const oneDecimal = (n: number) => Math.round(n * 10) / 10;

export function checkAffordability(i: AffordInputs): AffordResult {
  const price = i.priceUSD;
  const out: AffordResult = {
    verdict: "no_price", free: 0, leftAfter: 0, shortBy: 0, monthsToSave: null, goalsMoveBack: false,
    safetyNet: null, savingsAfter: null, shortAfterSavings: null,
    perYear: 0, shareOfIncomePct: null,
  };
  if (!(i.income > 0)) return { ...out, verdict: "no_income" };
  if (!Number.isFinite(price) || price <= 0) return out;

  if (i.kind === "once") {
    const free = cents(i.leftThisCycle - i.billsStillDue - i.debtsStillDue);
    out.free = free;
    const { balance, targetAmount, targetMonths } = i.safetyNet;
    const essentials = targetMonths > 0 ? targetAmount / targetMonths : 0;
    if (essentials > 0) {
      out.safetyNet = {
        monthsNow: oneDecimal(Math.max(0, balance) / essentials),
        monthsAfter: oneDecimal(Math.max(0, balance - price) / essentials),
        holdsIt: balance >= price,
      };
    }
    if (price <= free) {
      return { ...out, verdict: "fits", leftAfter: cents(free - price) };
    }
    out.shortBy = cents(price - Math.max(0, free));
    if (i.monthlySavings > 0) {
      out.monthsToSave = Math.ceil(out.shortBy / i.monthlySavings); // what you're short by (docs/plans/months-to-save.md)
      out.goalsMoveBack = i.goalsActive > 0;
      return { ...out, verdict: "save_first" };
    }
    return { ...out, verdict: "no_plan" };
  }

  // Every month.
  const usual = cents(i.usualMonthLeft);
  out.free = usual;
  out.perYear = cents(price * 12);
  out.shareOfIncomePct = Math.round((price / i.income) * 100);
  if (price <= usual) return { ...out, verdict: "fits", leftAfter: cents(usual - price) };
  const gap = cents(price - Math.max(0, usual));
  out.shortBy = gap;
  const savings = Math.max(0, i.monthlySavings);
  if (gap <= savings) return { ...out, verdict: "save_less", savingsAfter: cents(savings - gap) };
  return { ...out, verdict: "doesnt_fit", shortAfterSavings: cents(gap - savings) };
}

/** The cycles a usual month is worked out from: the last three FINISHED ones that had income. */
function usualCycles<T extends { income: number }>(trend: readonly T[]): T[] {
  return trend.slice(0, -1).filter((r) => r.income > 0).slice(-3);
}

/**
 * What a usual month adds to net worth (docs/plans/four-from-the-audit.md, 2): income minus Needs and Wants, averaged
 * over the same cycles as usualMonthLeft. Saving is put back, since `spend` holds it and what's saved is still owned.
 * Null with no finished cycle: this one, part way through, says nothing about a month.
 */
export function usualMonthKept(
  trend: readonly { ymKey: number; income: number; spend: number; savingsContrib: number }[],
): { kept: number; cycles: number[] } | null {
  const finished = usualCycles(trend);
  if (finished.length === 0) return null;
  const sum = finished.reduce((s, r) => s + (r.income - r.spend + r.savingsContrib), 0);
  return { kept: cents(sum / finished.length), cycles: finished.map((r) => r.ymKey) };
}

/**
 * A usual month's left-over: income minus spending and saving (the cash flow chart's figures, whose `spend` already
 * holds saving), averaged over the last three FINISHED cycles that had income. The trend's last row is the cycle
 * you're in and is left out, since it's only part way through. With none finished, this cycle's figure, said so.
 */
export function usualMonthLeft(
  trend: readonly { income: number; spend: number }[],
  thisCycleLeft: number,
): { left: number; fromThisCycle: boolean } {
  const finished = usualCycles(trend);
  if (finished.length === 0) return { left: cents(thisCycleLeft), fromThisCycle: true };
  const sum = finished.reduce((s, r) => s + (r.income - r.spend), 0);
  return { left: cents(sum / finished.length), fromThisCycle: false };
}

/** The recurring bills dated before `endISO` (the next payday, exclusive), overdue ones included, in dollars. */
export function billsDueBefore(
  renewals: readonly { amount: number; currency: string; dueDate: string }[],
  endISO: string,
  toUSD: (amount: number, currency: string) => number,
): number {
  return cents(renewals.filter((r) => r.dueDate < endISO).reduce((s, r) => s + toUSD(r.amount, r.currency), 0));
}

const localISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Everything checkAffordability needs for one price, from the account and Home's figures: this cycle's left-over, the
 * bills and debt payments due before the next payday, the usual month, savings, the safety net and the goals still being saved for.
 * Shared by the Can I afford it? screen and the wishlist's button (docs/plans/wishlist-check.md).
 */
export function affordInputsFor(financials: LocalFinancials, dash: DashboardPayload, priceUSD: number, kind: AffordKind): AffordInputs {
  const left = monthSummary(dash.month).left;
  const payday = paydayOf(financials);
  const { end } = cycleBounds(currentCycleKey(dash.anchor, payday), payday);
  const usual = usualMonthLeft(dash.sixMonthTrend, left);
  const today = calendarDayOf(dash.anchor);
  const bills = billsBeforePayday(financials, today, localISO(end));
  const followed = followedPlan(financials, dash);
  const figures = {
    priceUSD, kind, income: financials.income ?? 0,
    leftThisCycle: left,
    // Every bill before payday, not Renewing soon's 7 days (docs/plans/bills-before-payday.md).
    billsStillDue: billsDueBefore(bills, localISO(end), makeToUSDLive(financials)),
    billsOverdue: bills.filter((b) => b.dueDate < today).length,
    debtsStillDue: cents(debtPaymentsDue(financials, dash.anchor).reduce((s, d) => s + d.amountUSD, 0)),
    monthlySavings: Math.max(0, dash.budgetTargets.savings),
    usualMonthLeft: usual.left, usualFromThisCycle: usual.fromThisCycle,
    safetyNet: { balance: dash.emergencyFund.balance, targetAmount: dash.emergencyFund.targetAmount, targetMonths: dash.emergencyFund.targetMonths },
    goalsActive: dash.goals.filter((g) => !g.paused && !g.achieved && !g.missing).length,
  };
  if (!followed) return figures;
  const { average } = followed;
  return {
    ...figures, fromYearPlan: true, income: average.pay,
    leftThisCycle: cents(followed.pay - dash.month.needsSpend - dash.month.wantsSpend - dash.month.savingsContrib - followed.stillToPut),
    // One payment can wait for what isn't spoken for at all, so what's left over counts beside what's saved.
    monthlySavings: kind === "once" ? cents(average.setAside + Math.max(0, average.spare)) : average.setAside,
    usualMonthLeft: average.spare, usualFromThisCycle: false,
  };
}
