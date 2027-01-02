// A rate check on payday (owner, 24 Dec 2026: "Continue the improvement"; feature 4 of the ESSA deep dive; plan
// docs/plans/payday-rate-check.md). In the first week of a cycle, Home asks once about each rate not checked since
// payday. Rates stay typed by hand: nothing is fetched. Reads only; Keep it is the Currency screen's own confirm.
import { ledgerCodes, lbpRateOf, liveRateFor, paydayOf, type LocalFinancials } from "./localData";
import { currentCycleKey, cycleBounds } from "./period";
import { PAYDAY_PLAN_DAYS } from "./paydayPlan";
import { number, signed } from "./figures";
import { t } from "./words";

export interface RateToCheck { code: string; rate: number }

const DAY_MS = 86_400_000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** The rates to ask about now: lira first, then each added currency, each not checked since this cycle began. */
export function ratesToCheck(d: LocalFinancials, now: Date = new Date()): RateToCheck[] {
  if (!((d.income ?? 0) > 0)) return [];
  const payday = paydayOf(d);
  const { start } = cycleBounds(currentCycleKey(now, payday), payday);
  const dayOfCycle = Math.round((midnight(now).getTime() - midnight(start).getTime()) / DAY_MS);
  if (dayOfCycle < 0 || dayOfCycle >= PAYDAY_PLAN_DAYS) return [];
  const checkedSincePayday = (at: string | undefined) => !!at && new Date(at).getTime() >= midnight(start).getTime();
  const out: RateToCheck[] = [];
  for (const code of ledgerCodes(d)) {
    if (code === "USD") continue;
    const rate = code === "LBP" ? lbpRateOf(d) : liveRateFor(d, code);
    const at = code === "LBP" ? d.lbpRateUpdatedAt : d.rates?.[code]?.updatedAt;
    if (rate === null || !(rate > 0) || checkedSincePayday(at)) continue;
    out.push({ code, rate });
  }
  return out;
}

/** The question, with the rate as it was typed (a draft for the owner's word). */
export function rateQuestion(r: RateToCheck): string {
  return r.code === "LBP"
    ? t("Is the lira rate still {rate} per $1?", { rate: signed("L£", r.rate, 0) })
    : t("Is the {code} rate still {rate} per $1?", { code: r.code, rate: number(r.rate, 6) });
}
