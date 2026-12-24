// A cash count on payday (owner, 24 Dec 2026: "Continue the improvement"; plan docs/plans/payday-cash-count.md). In the
// first week of a cycle, the cash balances in Balance Check not counted since payday. Reads only.
import { paydayOf, type LocalFinancials } from "./localData";
import { currentCycleKey, cycleBounds } from "./period";
import { PAYDAY_PLAN_DAYS } from "./paydayPlan";

const DAY_MS = 86_400_000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** The names of the cash balances to count now, in Balance Check's order. */
export function cashToCount(d: LocalFinancials, now: Date = new Date()): string[] {
  if (!((d.income ?? 0) > 0)) return [];
  const payday = paydayOf(d);
  const { start } = cycleBounds(currentCycleKey(now, payday), payday);
  const day0 = midnight(start).getTime();
  const dayOfCycle = Math.round((midnight(now).getTime() - day0) / DAY_MS);
  if (dayOfCycle < 0 || dayOfCycle >= PAYDAY_PLAN_DAYS) return [];
  return (d.trackedBalances ?? [])
    .filter((b) => b.paymentMethod === "cash" && !(b.actualBalanceDate && new Date(b.actualBalanceDate).getTime() >= day0))
    .map((b) => b.name);
}

/** The card's line (a draft for the owner's word). */
export function cashCountLine(names: string[]): string {
  const list = names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Payday is a good time to count ${list}, so a missed entry shows up while you still remember it.`;
}
