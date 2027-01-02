// "What if" (docs/plans/year-plan.md, part 9): the year plan again, with one or two things changed. Reads only; nothing is saved.
import type { DashboardPayload } from "./computeDashboard";
import type { LocalFinancials } from "./localData";
import { yearPlan, type YearPlan, type YearPlanSettings } from "./yearPlan";
import { keepPlan, movedSince, type Moved } from "./yearPlanEdit";
import { movedLine, yearHeadline } from "./yearPlanWords";
import type { PotKey } from "./yearPlanWalk";
import { t } from "./words";

export interface WhatIf {
  /** Dollars past the plan's living money, in every cycle. */
  livingOver: number;
  /** One pot that costs more, in its own currency. */
  more?: { pot: PotKey; amount: number };
}

/** The plan with that changed, and the pots it moves. */
export function whatIf(data: LocalFinancials, dash: DashboardPayload, settings: YearPlanSettings, w: WhatIf): { plan: YearPlan; moved: Moved[] } {
  const plan = yearPlan(data, dash, { ...settings, living: settings.living + w.livingOver }, { more: w.more });
  const asPlanned = keepPlan(settings, yearPlan(data, dash, settings), "").kept!;
  return { plan, moved: movedSince(asPlanned, plan) };
}

export function whatIfLines(data: LocalFinancials, { plan, moved }: ReturnType<typeof whatIf>): { title: string; lines: string[] } {
  const inTheWay = plan.addsUp ? [] : yearHeadline(data, plan).lines;
  return {
    title: plan.addsUp ? t("The year still adds up.") : t("The year wouldn't add up."),
    lines: [...inTheWay, ...(moved.length > 0 ? moved.map((m) => movedLine(data, m)) : [t("Nothing moves in the year shown.")])],
  };
}
