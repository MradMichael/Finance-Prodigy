// What the Year plan page says (docs/plans/year-plan.md, part 4). Every sentence is a draft for the owner's word.
import { money } from "../components/screens/shared";
import { number } from "./figures";
import { fmtDate, paydayOf, type LocalFinancials } from "./localData";
import { cycleLabel, type CycleKey } from "./period";
import { listed } from "./phrases";
import { t, tn } from "./words";
import type { LeftOutWhy, YearPlan, YearPlanPot } from "./yearPlan";

/** A cycle by its name: "May 2027", or its days for a payday in the month ("26 May – 25 Jun"). */
export const cycleName = (data: LocalFinancials, key: CycleKey) => cycleLabel(key, paydayOf(data));

/** The line at the top: whether the year adds up, and what stands in the way. */
export function yearHeadline(plan: YearPlan): { title: string; lines: string[] } {
  if (plan.addsUp) return { title: t("The year adds up"), lines: [t("All {n} pay cycles are covered.", { n: number(plan.cycles.length) })] };
  const short = plan.cycles.filter((c) => c.short > 0).length, late = plan.pots.filter((p) => p.late).length;
  return {
    title: t("The year doesn't add up yet"),
    lines: [
      ...(short > 0 ? [tn(short, "{n} pay cycle is short of money.", "{n} pay cycles are short of money.")] : []),
      ...(late > 0 ? [tn(late, "{n} goal won't be ready by its date.", "{n} goals won't be ready by their dates.")] : []),
    ],
  };
}

export const potName = (pot: Pick<YearPlanPot, "kind" | "name">) => (pot.kind === "safetyNet" ? t("Safety net") : pot.name);

/** When a pot is ready, or a debt paid off. */
export function potWhen(data: LocalFinancials, pot: YearPlanPot): string {
  if (pot.readyIn === null) return t("After the year shown");
  const cycle = cycleName(data, pot.readyIn);
  return pot.kind === "debt" ? t("Paid off: {cycle}", { cycle }) : t("Ready: {cycle}", { cycle });
}
/** A goal that won't make its own date. */
export const potLate = (pot: YearPlanPot): string | null => (pot.late && pot.dueDate ? t("Later than its date, {date}", { date: fmtDate(pot.dueDate) }) : null);

/** A payment that ends in the cycle at `place`, and what it frees from the next one. */
export function endingLine(data: LocalFinancials, plan: YearPlan, place: number, ending: { name: string; amount: number }): string {
  const next = plan.cycles[place + 1];
  return next && ending.amount > 0
    ? t("{name} ends: {amount} more each cycle from {cycle}.", { name: ending.name, amount: money(ending.amount), cycle: cycleName(data, next.key) })
    : t("{name}: last payment.", { name: ending.name });
}

/** Where the living money comes from, while ESSA suggests it. */
export function livingLine(from: { amount: number; from: "cycles" | "budget"; cycles: number }): string {
  const amount = money(from.amount);
  return from.from === "budget"
    ? t("Living money is {amount} a cycle: your Budget, less bills and debt payments. Once a cycle has finished, it follows what you spend.", { amount })
    : tn(from.cycles, "Living money is {amount} a cycle: what you spent in {n} finished cycle, without bills and debt payments.", "Living money is {amount} a cycle: the average of {n} finished cycles, without bills and debt payments.", { amount });
}

/** What the plan can't count, by name, one line for each reason. */
export function leftOutLines(plan: YearPlan): string[] {
  const say: Record<LeftOutWhy, (names: string) => string> = {
    missing: (names) => t("Not in the plan, something is missing: {names}.", { names }),
    noRate: (names) => t("Not in the plan, its currency has no rate: {names}.", { names }),
    paused: (names) => t("Not in the plan, paused: {names}.", { names }),
    deleted: (names) => t("Not in the plan, deleted: {names}.", { names }),
  };
  return (Object.keys(say) as LeftOutWhy[]).flatMap((why) => {
    const names = plan.leftOut.filter((x) => x.why === why).map((x) => x.name);
    return names.length ? [say[why](listed(names))] : [];
  });
}
