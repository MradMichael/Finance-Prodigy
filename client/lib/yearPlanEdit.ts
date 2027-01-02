// The changes a person makes to the year plan (docs/plans/year-plan.md, part 5), on its settings alone. Nothing here saves.
import { periodAfter, type CycleKey, type Payday } from "./period";
import type { YearPlan, YearPlanPot, YearPlanSettings } from "./yearPlan";
import type { PotKey } from "./yearPlanWalk";

/** Expected pay, where a pot's key goes. */
export const PAY = "pay";
type What = typeof PAY | PotKey;
type Entry = { from: CycleKey; amount: number | null };

/** Every change to one thing, earliest first. */
const entriesOf = (s: YearPlanSettings, what: What): Entry[] =>
  (what === PAY ? [...(s.pay ?? [])] : (s.amounts ?? []).filter((a) => a.pot === what).map(({ from, amount }) => ({ from, amount })))
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));

/** What's in force just before a cycle: null for the plan's own, or Setup's salary. */
const before = (entries: readonly Entry[], key: CycleKey): number | null => entries.filter((e) => e.from < key).at(-1)?.amount ?? null;

/** The settings with one thing's changes replaced. One that says what already holds, with nothing before it, says nothing. */
function withEntries(s: YearPlanSettings, what: What, entries: readonly Entry[]): YearPlanSettings {
  const sorted = [...entries].sort((a, b) => (a.from < b.from ? -1 : 1));
  while (sorted[0]?.amount === null) sorted.shift();
  const { pay, amounts, ...rest } = s;
  const nextPay = what === PAY ? sorted : pay ?? [];
  const nextAmounts = what === PAY ? amounts ?? [] : [...(amounts ?? []).filter((a) => a.pot !== what), ...sorted.map((e) => ({ pot: what, ...e }))];
  return { ...rest, ...(nextPay.length ? { pay: nextPay } : {}), ...(nextAmounts.length ? { amounts: nextAmounts } : {}) };
}

/** A pot moved one place among those on the page. One that isn't on it (ready, paused, deleted) keeps its own place. */
export function movePot(s: YearPlanSettings, shown: readonly PotKey[], pot: PotKey, by: -1 | 1): YearPlanSettings {
  const other = shown[shown.indexOf(pot) + by];
  if (other === undefined) return s;
  const full = [...new Set([...s.order, ...shown])];
  return { ...s, order: full.map((k) => (k === pot ? other : k === other ? pot : k)) };
}

/** An amount from a cycle on, or for that cycle only: the next one then goes back to what held before, unless it has its own. */
export function setAmount(s: YearPlanSettings, what: What, from: CycleKey, amount: number, only: boolean, payday: Payday): YearPlanSettings {
  const was = amountsSet(s, what, payday).find((c) => c.from === from && !c.only)?.amount;
  const kept = entriesOf(removeAmount(s, what, from, payday), what);
  const next = periodAfter(from, payday);
  const back = only && !kept.some((e) => e.from === next) ? [{ from: next, amount: was ?? before(kept, from) }] : [];
  return withEntries(s, what, [...kept, { from, amount }, ...back]);
}

/** The change in a cycle taken away, with the one that ended it when it was for that cycle only. */
export function removeAmount(s: YearPlanSettings, what: What, from: CycleKey, payday: Payday): YearPlanSettings {
  const entries = entriesOf(s, what);
  const gone = amountsSet(s, what, payday).find((c) => c.from === from);
  const ends = gone?.only ? periodAfter(from, payday) : null;
  return withEntries(s, what, entries.filter((e) => e.from !== from && e.from !== ends));
}

/** The changes to one thing as a person made them: an amount from a cycle on, or for one cycle only. */
export function amountsSet(s: YearPlanSettings, what: What, payday: Payday): { from: CycleKey; amount: number; only: boolean }[] {
  const entries = entriesOf(s, what);
  const out: { from: CycleKey; amount: number; only: boolean }[] = [];
  let ended: CycleKey | null = null;
  for (const [i, e] of entries.entries()) {
    if (e.amount === null || e.from === ended) continue;
    const next = entries[i + 1];
    const only = next !== undefined && next.from === periodAfter(e.from, payday) && next.amount === before(entries, e.from);
    if (only) ended = next.from;
    out.push({ from: e.from, amount: e.amount, only });
  }
  return out;
}

/** Without the changes of cycles now past that a later one replaced. */
export function tidied(s: YearPlanSettings, now: CycleKey): YearPlanSettings {
  return [PAY, ...new Set((s.amounts ?? []).map((a) => a.pot))].reduce((left, what) => {
    const entries = entriesOf(left, what), inForce = entries.filter((e) => e.from <= now).at(-1);
    return withEntries(left, what, entries.filter((e) => e.from > now || e === inForce));
  }, s);
}

/** "Keep this plan" (part 6): the settings as they are, with the cycle each pot is ready in, to say later what moved. */
export function keepPlan(s: YearPlanSettings, plan: YearPlan, today: string): YearPlanSettings {
  return { ...s, kept: { on: today, until: plan.cycles[plan.cycles.length - 1].key, months: Object.fromEntries(plan.pots.map((p) => [p.key, p.readyIn])) } };
}

export interface Moved { pot: YearPlanPot; now: CycleKey | null; then: CycleKey | null; later: boolean }
/**
 * The pots that aren't ready in the cycle they were to be, in the plan's order. One that wasn't to be ready in the year kept
 * has moved only if it's ready within that year now. One that's done, paused or deleted since isn't here.
 */
export function movedSince(kept: NonNullable<YearPlanSettings["kept"]>, plan: YearPlan): Moved[] {
  return plan.pots.flatMap((pot) => {
    const then = kept.months[pot.key];
    if (then === undefined) return [];
    const now = pot.readyIn;
    if (then === null ? now === null || now > kept.until : now === then) return [];
    return [{ pot, now, then, later: then !== null && (now === null || now > then) }];
  });
}
