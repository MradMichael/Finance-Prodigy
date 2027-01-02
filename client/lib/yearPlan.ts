// The year plan (docs/plans/year-plan.md): the next 12 pay cycles, from what ESSA knows and the three things a person sets:
// living money, an order, and amounts where they want them. Reads only; the sums are lib/yearPlanWalk.ts.
import {
  FREQ_MONTHLY, contributionToGoal, countedTransactions, derivedDebtBalance, goalProgress, isRecurringActive, liveRateFor, makeToUSDLive,
  makeToUSDOn, nextOccurrence, paydayOf, recurringPaidSoFar, roundMoney, settingsEdited,
  type CountedTransaction, type Currency, type LocalFinancials, type StoredRecurring,
} from "./localData";
import type { DashboardPayload } from "./computeDashboard";
import { currentCycleKey, cycleBounds, periodAfter, periodBefore, transactionsInCycle, type CycleKey, type Payday } from "./period";
import { billsBeforePayday, type BillBeforePayday } from "./billsBeforePayday";
import { debtPaymentsDue, typedDebtPayments } from "./debtPaymentsDue";
import { billHintKey } from "./billHints";
import { tiedToNothing } from "./alreadyLogged";
import { spendingEffect } from "./spending";
import { debtBalanceMissing, debtTermsMissing } from "./missing";
import { isMissing, orZero } from "./amount";
import { addDays, asCalendarDay, calendarDayOf } from "./calendarDay";
import { SAFETY_NET, debtPot, goalPot, walkCycles, type PotKey, type WalkCycle, type WalkDebt, type WalkPot } from "./yearPlanWalk";

export const YEAR_PLAN_CYCLES = 12;

/** What the person sets. Everything else comes from the account. */
export interface YearPlanSettings {
  /** Living money for a pay cycle, in dollars. */
  living: number;
  /** Expected pay, in dollars, from a cycle on, everything that cycle brings included; null goes back to Setup's salary. */
  pay?: readonly { from: CycleKey; amount: number | null }[];
  order: readonly PotKey[];
  /** An amount for a pot from a cycle on, in the pot's own currency; null lets the plan decide again. */
  amounts?: readonly { pot: PotKey; from: CycleKey; amount: number | null }[];
  /** "Keep this plan": the day, the last cycle shown then, and the cycle each pot was to be ready in (null: not by that one). */
  kept?: { on: string; until: CycleKey; months: Readonly<Record<PotKey, CycleKey | null>> };
}

/** The save for a year plan, stamped as its own setting; undefined takes the plan away. Only the person's own change calls it. */
export function yearPlanPatch(d: Pick<LocalFinancials, "settingsUpdatedAt">, plan: YearPlanSettings | undefined, at?: string): Pick<LocalFinancials, "yearPlan" | "settingsUpdatedAt"> {
  return { yearPlan: plan, ...settingsEdited(d, ["yearPlan"], at) };
}

export interface YearPlanPot {
  key: PotKey;
  kind: "safetyNet" | "goal" | "debt";
  /** Empty for the safety net: the screen names it. */
  name: string;
  currency: Currency;
  /** In dollars: what it holds now, or for a debt what's owed. */
  balance: number;
  /** In dollars; null for a debt. */
  target: number | null;
  /** The same two in the pot's own currency. */
  own: { balance: number; target: number | null };
  /** A goal's own date. */
  dueDate: string | null;
  /** The cycle it's ready in, or paid off in; null when it isn't by the last one shown. */
  readyIn: CycleKey | null;
  /** It won't be ready by its own date: that passed already, or comes before the cycle it's ready in. */
  late: boolean;
}

export interface YearPlanCycle {
  key: CycleKey;
  pay: number;
  /** Bills and minimum debt payments. */
  fixed: number;
  /** Of `fixed`, minimum debt payments and the bills that pay a debt. */
  debtPayments: number;
  living: number;
  setAside: number;
  /** Each pot that gets money, or is unfinished: what goes in this cycle, and what it holds (or owes) after. */
  pots: { key: PotKey; amount: number; balance: number; ready: boolean }[];
  /** Saved this cycle for no pot. */
  savedElsewhere: number;
  spare: number;
  short: number;
  /** Payments that end in this cycle, and what each took from one: free from the next. 0 when it wasn't paid every cycle. */
  ending: { name: string; amount: number }[];
}

export type LeftOutWhy = "paused" | "deleted" | "missing" | "noRate";
export interface YearPlan {
  /** This cycle first. */
  cycles: YearPlanCycle[];
  /** In order. */
  pots: YearPlanPot[];
  /** No cycle is short, and every goal is ready by its own date. */
  addsUp: boolean;
  /** Goals, debts and bills the plan can't count, by name. */
  leftOut: { name: string; why: LeftOutWhy }[];
  /** This cycle: what's still to put away, by pot, and what's left of the living money. */
  now: { toPut: { key: PotKey; amount: number }[]; stillToPut: number; livingLeft: number };
}

const localISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const nameKey = (name: string) => billHintKey(name, "USD");

/** The entry in force for a cycle: the latest from that cycle or before. */
function inForce<T extends { from: CycleKey }>(list: readonly T[], key: CycleKey): T | null {
  let best: T | null = null;
  for (const e of list) if (e.from <= key && (best === null || e.from >= best.from)) best = e;
  return best;
}

/** The test for a payment ESSA has as a bill or a debt: linked to one, or typed by hand under its name. */
function fixedPayments(data: LocalFinancials): (t: CountedTransaction) => boolean {
  const names = new Set((data.recurring ?? []).map((r) => billHintKey(r.name, r.currency)));
  const typedForDebt = typedDebtPayments(data);
  return (t) => t.recurringId != null || t.extraForRecurringId != null || t.debtId != null || typedForDebt(t)
    || (tiedToNothing(t) && names.has(billHintKey(t.description, t.currency)));
}

/** What a cycle's living cost, in dollars: Needs and Wants, without bills and debt payments. Null with nothing logged. */
function livingSpent(data: LocalFinancials, key: CycleKey, payday: Payday): number | null {
  const toUSDOn = makeToUSDOn(data);
  const isFixed = fixedPayments(data);
  let sum = 0, any = false;
  for (const t of countedTransactions(transactionsInCycle(data.transactions ?? [], key, payday))) {
    const e = spendingEffect(t);
    if (e === null || e.bucket === "SAVINGS" || isFixed(t)) continue;
    any = true;
    sum += e.sign * toUSDOn(t.amount, t.currency, t.date);
  }
  return any ? sum : null;
}

/**
 * The living money ESSA suggests, in whole dollars: the average of the last three finished cycles, bills and debt payments
 * taken out. With none to go by, the Budget's Needs and Wants less the bills and debt payments of the next cycle.
 */
export function suggestedLiving(data: LocalFinancials, dash: DashboardPayload): { amount: number; from: "cycles" | "budget"; cycles: number } {
  const payday = paydayOf(data);
  const current = currentCycleKey(dash.anchor, payday);
  const spent = [3, 2, 1].map((n) => livingSpent(data, periodBefore(current, payday, n), payday)).filter((s): s is number => s !== null);
  if (spent.length > 0) return { amount: Math.max(0, Math.round(spent.reduce((s, n) => s + n, 0) / spent.length)), from: "cycles", cycles: spent.length };
  // All the pay as living money, so nothing is paid ahead on a debt and its next minimum still counts.
  const next = yearPlan(data, dash, { living: Math.max(data.income, dash.month.income), order: [] }, { cycles: 2 }).cycles[1];
  const budget = (data.income * (dash.budgetTargetPct.needs + dash.budgetTargetPct.wants)) / 100;
  return { amount: Math.max(0, Math.round(budget - next.fixed)), from: "budget", cycles: 0 };
}

/** The plan before anyone changes it: the safety net, then debts from the highest rate, then goals by their date. */
export function suggestedSettings(data: LocalFinancials, dash: DashboardPayload): YearPlanSettings {
  return { living: suggestedLiving(data, dash).amount, order: [] };
}

/** `more`: one pot tried at a higher amount, in its own currency ("What if"). */
export function yearPlan(data: LocalFinancials, dash: DashboardPayload, settings: YearPlanSettings, opts: { cycles?: number; more?: { pot: PotKey; amount: number } } = {}): YearPlan {
  const now = dash.anchor;
  const payday = paydayOf(data);
  const toUSD = makeToUSDLive(data);
  const today = calendarDayOf(now);
  const keys: CycleKey[] = [currentCycleKey(now, payday)];
  while (keys.length < (opts.cycles ?? YEAR_PLAN_CYCLES)) keys.push(periodAfter(keys[keys.length - 1], payday));
  const bounds = keys.map((key) => cycleBounds(key, payday));
  const starts = bounds.map((b) => localISO(b.start));
  const endISO = localISO(bounds[bounds.length - 1].end);
  /** The place of the cycle a day is in; what's due from before is this cycle's to pay. */
  const placeOf = (day: string) => Math.max(0, starts.filter((s) => s <= day).length - 1);
  const leftOut: YearPlan["leftOut"] = [];
  const noRate = (currency: Currency) => liveRateFor(data, currency) === null;
  const more = (pot: PotKey) => (opts.more?.pot === pot ? opts.more.amount : 0);

  // ── Pots ─────────────────────────────────────────────────────────
  const pots = new Map<PotKey, Omit<YearPlanPot, "readyIn" | "late">>();
  const saving: WalkPot[] = [];
  const net = dash.emergencyFund;
  if (net.targetAmount > 0 && net.remaining > 0) {
    const target = net.targetAmount + more(SAFETY_NET);
    pots.set(SAFETY_NET, { key: SAFETY_NET, kind: "safetyNet", name: "", currency: "USD", balance: net.balance, target, own: { balance: net.balance, target }, dueDate: null });
    saving.push({ key: SAFETY_NET, held: net.balance, need: net.remaining + more(SAFETY_NET) });
  }

  const owed: WalkDebt[] = [];
  const debtOfName = new Map<string, PotKey>();
  const dueNow = new Map(debtPaymentsDue(data, now).map((d) => [d.id, d.amountUSD]));
  const counted = countedTransactions(transactionsInCycle(data.transactions ?? [], keys[0], payday));
  const toUSDOn = makeToUSDOn(data);
  for (const d of [...(data.debts ?? [])].sort((a, b) => orZero(b.apr) - orZero(a.apr))) {
    if (debtBalanceMissing(d)) { leftOut.push({ name: d.name, why: "missing" }); continue; }
    const key = debtPot(d.id);
    const balance = derivedDebtBalance(d, data.transactions ?? [], data) + more(key);
    if (!(balance > 0)) continue;
    if (noRate(d.currency)) { leftOut.push({ name: d.name, why: "noRate" }); continue; }
    // Its minimum still counts when its rate is missing; it can't be a pot without one.
    if (debtTermsMissing(d)) leftOut.push({ name: d.name, why: "missing" });
    else pots.set(key, { key, kind: "debt", name: d.name, currency: d.currency, balance: toUSD(balance, d.currency), target: null, own: { balance, target: null }, dueDate: null });
    debtOfName.set(nameKey(d.name), key);
    owed.push({
      key, balance: toUSD(balance, d.currency), aprPct: orZero(d.apr), minimum: toUSD(orZero(d.minPayment), d.currency),
      dueNow: dueNow.get(d.id) ?? 0, paidNow: counted.some((t) => t.debtId === d.id && t.amount !== 0),
    });
  }

  const byStored = new Map(dash.goals.map((g) => [g.storedId, g]));
  const goals = [...(data.goals ?? [])].sort((a, b) => a.targetDate.localeCompare(b.targetDate));
  for (const g of goals) {
    const shown = byStored.get(g.id);
    if (!shown || shown.achieved) continue;
    const why = shown.paused ? "paused" : shown.missing ? "missing" : noRate(g.currency) ? "noRate" : null;
    if (why) { leftOut.push({ name: g.name, why }); continue; }
    const key = goalPot(g.id);
    const own = { balance: goalProgress(g, data), target: orZero(g.targetAmount) + more(key) };
    const held = toUSD(own.balance, g.currency), target = toUSD(own.target, g.currency);
    pots.set(key, { key, kind: "goal", name: g.name, currency: g.currency, balance: held, target, own, dueDate: g.targetDate.slice(0, 10) });
    saving.push({ key, held, need: Math.max(0, target - held) });
  }
  for (const d of data.recentlyDeleted ?? []) {
    const key = d.collection === "goals" ? goalPot(d.key) : d.collection === "debts" ? debtPot(d.key) : null;
    if (key && settings.order.includes(key) && !pots.has(key) && typeof d.item?.name === "string") leftOut.push({ name: d.item.name, why: "deleted" });
  }
  const order = [...new Set([...settings.order.filter((key) => pots.has(key)), ...pots.keys()])];

  // ── Bills ────────────────────────────────────────────────────────
  const recurring = new Map((data.recurring ?? []).map((r) => [r.id, r]));
  for (const r of recurring.values()) {
    if (!isRecurringActive(r, now) && !(r.startDate > today)) continue;
    if (isMissing(r.amount)) leftOut.push({ name: r.name, why: "missing" });
    else if (noRate(r.currency)) leftOut.push({ name: r.name, why: "noRate" });
  }
  const bills = billsBeforePayday(data, today, endISO).map((b) => ({ ...b, place: placeOf(b.dueDate), usd: toUSD(b.amount, b.currency) }));
  const walk: WalkCycle[] = keys.map((key, i) => {
    const { start, end } = bounds[i];
    const lastDay = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1, 12);
    const debtBills = new Map<PotKey, number>();
    for (const r of recurring.values()) {
      const debt = debtOfName.get(nameKey(r.name));
      if (debt && (isRecurringActive(r, i === 0 ? now : start) || isRecurringActive(r, lastDay))) debtBills.set(debt, 0);
    }
    const goalBills: { pot: PotKey; amount: number }[] = [];
    let other = 0;
    for (const b of bills) {
      if (b.place !== i) continue;
      const debt = debtOfName.get(nameKey(b.name));
      const goal = goals.find((g) => g.name === b.name && g.targetDate.slice(0, 10) === b.dueDate && pots.has(goalPot(g.id)));
      if (debt) debtBills.set(debt, (debtBills.get(debt) ?? 0) + b.usd);
      else if (goal) goalBills.push({ pot: goalPot(goal.id), amount: b.usd });
      else other += b.usd;
    }
    const set = new Map<PotKey, number>();
    for (const pot of order) {
      const e = inForce((settings.amounts ?? []).filter((a) => a.pot === pot), key);
      if (e && e.amount !== null) set.set(pot, toUSD(e.amount, pots.get(pot)!.currency));
    }
    return { pay: inForce(settings.pay ?? [], key)?.amount ?? data.income, bills: other, living: settings.living, debtBills, goalBills, set, already: new Map(), savedElsewhere: 0 };
  });

  // ── This cycle, as it's really going ─────────────────────────────
  const isFixed = fixedPayments(data);
  const spent = dash.month.needsSpend + dash.month.wantsSpend;
  const lived = livingSpent(data, keys[0], payday) ?? 0;
  const already = new Map<PotKey, number>();
  const put = (key: PotKey, usd: number): number => {
    if (!(usd > 0)) return 0;
    already.set(key, (already.get(key) ?? 0) + usd);
    return usd;
  };
  let savedForNone = dash.month.savingsContrib;
  let paidAsFixed = spent - lived;
  const paidOn = new Map<string, number>();
  for (const t of counted) {
    const e = spendingEffect(t);
    if (e === null) continue;
    const usd = toUSDOn(t.amount, t.currency, t.date);
    if (t.debtId != null) {
      paidOn.set(t.debtId, (paidOn.get(t.debtId) ?? 0) + usd);
      if (e.bucket === "SAVINGS") { savedForNone -= usd; paidAsFixed += usd; }
    } else if (e.bucket === "SAVINGS") {
      const goal = t.goalId != null ? goals.find((g) => g.id === t.goalId) : undefined;
      if (isFixed(t)) { savedForNone -= usd; paidAsFixed += usd; }
      else if (goal && (pots.has(goalPot(goal.id)) || byStored.get(goal.id)?.achieved)) savedForNone -= put(goalPot(goal.id), Math.min(usd, toUSD(contributionToGoal(t, goal, data), goal.currency)));
      else if (net.targetAmount > 0) savedForNone -= put(SAFETY_NET, Math.min(usd, t.efAmount ?? 0));
    }
  }
  // Paid on a debt past its minimum: put in its pot, not one of the fixed payments.
  for (const d of data.debts ?? []) {
    const extra = (paidOn.get(d.id) ?? 0) - toUSD(orZero(d.minPayment), d.currency);
    if (extra > 0 && pots.has(debtPot(d.id)) && !walk[0].debtBills.has(debtPot(d.id))) { put(debtPot(d.id), extra); paidAsFixed -= extra; }
  }
  const typed = inForce(settings.pay ?? [], keys[0])?.amount ?? null;
  const cameIn = dash.month.income - data.income;
  walk[0] = {
    ...walk[0],
    // A typed amount is everything the cycle brings: never less than what has come in.
    pay: typed === null ? dash.month.income : Math.max(typed, cameIn),
    bills: walk[0].bills + paidAsFixed,
    living: Math.max(settings.living, lived),
    already, savedElsewhere: Math.max(0, savedForNone),
  };

  const { cycles, ready } = walkCycles(order, saving, owed, walk);

  // ── What the screens read ────────────────────────────────────────
  const shownPots = order.map((key): YearPlanPot => {
    const pot = pots.get(key)!;
    const place = ready.get(key);
    const late = pot.dueDate !== null && (pot.dueDate < today || pot.dueDate < (place === undefined ? endISO : starts[place]));
    return { ...pot, balance: roundMoney(pot.balance), target: pot.target === null ? null : roundMoney(pot.target), readyIn: place === undefined ? null : keys[place], late };
  });
  const shownCycles = cycles.map((c, i): YearPlanCycle => ({
    key: keys[i], pay: roundMoney(walk[i].pay), fixed: roundMoney(c.fixed), debtPayments: roundMoney(c.debtPayments), living: roundMoney(c.living), setAside: roundMoney(c.setAside),
    pots: [...c.pots].map(([key, p]) => ({ key, amount: roundMoney(p.amount), balance: roundMoney(p.balance), ready: p.ready })),
    savedElsewhere: roundMoney(walk[i].savedElsewhere), spare: roundMoney(c.spare), short: roundMoney(c.short),
    ending: [
      ...endingIn(bills.filter((b) => b.place === i), bills, recurring, data, i),
      ...owed.filter((d) => ready.get(d.key) === i && pots.has(d.key) && !walk[i].debtBills.has(d.key) && d.minimum > 0).map((d) => ({ name: pots.get(d.key)!.name, amount: roundMoney(d.minimum) })),
    ],
  }));
  const toPut = [...cycles[0].toPut].map(([key, amount]) => ({ key, amount: roundMoney(amount) })).filter((p) => p.amount > 0);
  return {
    cycles: shownCycles, pots: shownPots, leftOut,
    addsUp: shownCycles.every((c) => c.short === 0) && shownPots.every((p) => !p.late),
    now: { toPut, stillToPut: roundMoney(toPut.reduce((s, p) => s + p.amount, 0)), livingLeft: roundMoney(walk[0].living - lived) },
  };
}

/**
 * The bills whose last payment is in this cycle: those with an end date or a total that's reached. With each, what it took
 * from a cycle, or 0 for one paid less than once a month, whose money isn't there every cycle.
 */
function endingIn(
  here: readonly BillBeforePayday[], all: readonly (BillBeforePayday & { place: number })[],
  recurring: ReadonlyMap<string, StoredRecurring>, data: LocalFinancials, place: number,
): { name: string; amount: number }[] {
  const out: { name: string; amount: number }[] = [];
  const toUSD = makeToUSDLive(data);
  for (const id of new Set(here.map((b) => b.id))) {
    const r = recurring.get(id)!;
    const mine = all.filter((b) => b.id === id);
    const total = orZero(r.totalAmount);
    if ((!r.endDate && !(total > 0)) || mine.some((b) => b.place > place)) continue;
    const paid = recurringPaidSoFar(r, data.transactions ?? [], data) + mine.reduce((s, b) => s + b.amount, 0);
    const over = (total > 0 && roundMoney(total - paid) <= 0)
      || nextOccurrence({ ...r, totalAmount: null }, addDays(asCalendarDay(mine[mine.length - 1].dueDate), 1)) === null;
    const perCycle = FREQ_MONTHLY[r.frequency] >= 1 ? toUSD(orZero(r.amount) * FREQ_MONTHLY[r.frequency], r.currency) : 0;
    if (over) out.push({ name: r.name, amount: roundMoney(perCycle) });
  }
  return out;
}

/**
 * When the plan has all of these pots ready: the cycle, and how many cycles that takes, this one counted, as Projections counts
 * its months. Both null when one isn't ready in the year shown; null alone when none of them is in the plan.
 */
export function readyTogether(plan: YearPlan, of: (pot: YearPlanPot) => boolean): { cycle: CycleKey | null; months: number | null } | null {
  const pots = plan.pots.filter(of);
  if (pots.length === 0) return null;
  if (pots.some((p) => p.readyIn === null)) return { cycle: null, months: null };
  const place = Math.max(...pots.map((p) => plan.cycles.findIndex((c) => c.key === p.readyIn)));
  return { cycle: plan.cycles[place].key, months: place + 1 };
}
