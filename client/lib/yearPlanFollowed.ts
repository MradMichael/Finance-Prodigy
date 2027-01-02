// What the other screens take from the year plan once the person has one (docs/plans/year-plan.md, part 7): the Payday plan
// card, Day by day and Can I afford it?. Without one they stay on the Budget's percentages. Reads only, in dollars.
import type { DashboardPayload } from "./computeDashboard";
import { billsThisCycle } from "./billsBeforePayday";
import { roundMoney, type LocalFinancials } from "./localData";
import { yearPlan, type YearPlan } from "./yearPlan";

export interface FollowedPlan {
  plan: YearPlan;
  /** This cycle's pay, as the plan has it. */
  pay: number;
  /** Still to put away this cycle. */
  stillToPut: number;
  /** This cycle's savings target: what's saved, the Savings bills still due, and what's still to put away. */
  savingsTarget: number;
  /** What's for bills, debt payments and living this cycle: the pay less the target. */
  toSpend: number;
  /** The next 11 cycles, on average: yearly bills and pots that fill up count for their share. */
  average: { pay: number; setAside: number; spare: number };
}

export function followedPlan(data: LocalFinancials, dash: DashboardPayload): FollowedPlan | null {
  if (!data.yearPlan) return null;
  const plan = yearPlan(data, dash, data.yearPlan);
  const savingsBills = billsThisCycle(data, dash.anchor).filter((b) => b.bucket === "SAVINGS").reduce((s, b) => s + b.amountUSD, 0);
  const { pay } = plan.cycles[0], { stillToPut } = plan.now;
  const savingsTarget = roundMoney(dash.month.savingsContrib + savingsBills + stillToPut);
  const next = plan.cycles.slice(1);
  const mean = (of: (c: YearPlan["cycles"][number]) => number) => roundMoney(next.reduce((s, c) => s + of(c), 0) / next.length);
  return {
    plan, pay, stillToPut, savingsTarget, toSpend: roundMoney(pay - savingsTarget),
    average: { pay: mean((c) => c.pay), setAside: mean((c) => c.setAside), spare: mean((c) => c.spare - c.short) },
  };
}
