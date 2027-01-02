// The year plan's sums (docs/plans/year-plan.md): pay cycle after pay cycle, what comes in, what it pays, and which pot
// takes the rest. A pot is a goal, the safety net or a debt. Plain figures in dollars: nothing here reads the account.
import { addMonthInterest, payOn } from "./debtEngine";

/** The safety net's pot, or a goal's or a debt's: "goal:<id>", "debt:<id>". */
export type PotKey = string;
export const SAFETY_NET: PotKey = "safety-net";
export const goalPot = (id: string): PotKey => `goal:${id}`;
export const debtPot = (id: string): PotKey => `debt:${id}`;

/** Under half a cent is nothing, as in the debt payoff. */
const NOTHING = 0.005;

export interface WalkDebt {
  key: PotKey;
  balance: number;
  aprPct: number;
  minimum: number;
  /** What's still due of this cycle's minimum. */
  dueNow: number;
  /** Something was paid on it this cycle already, so this cycle's interest is in its balance. */
  paidNow: boolean;
}
/** The safety net or a goal: what it holds and what it still needs. */
export interface WalkPot { key: PotKey; held: number; need: number }

export interface WalkCycle {
  pay: number;
  /** Bills paid from pay, without those that pay a debt or that a goal was saved for. */
  bills: number;
  living: number;
  /** A bill under a debt's name: it pays the debt, in place of its minimum. 0 in a cycle it isn't dated in. */
  debtBills: ReadonlyMap<PotKey, number>;
  /** A bill a goal was saved for: paid from the goal, and from pay for what the goal lacks. */
  goalBills: readonly { pot: PotKey; amount: number }[];
  /** A set amount for a pot, on top of a debt's minimum. */
  set: ReadonlyMap<PotKey, number>;
  /** Already put in a pot this cycle, and in `held` or off the debt. */
  already: ReadonlyMap<PotKey, number>;
  /** Saved this cycle for no pot. */
  savedElsewhere: number;
}

export interface WalkedPot {
  /** Put in it this cycle. */
  amount: number;
  /** What it holds after, or what's still owed. */
  balance: number;
  /** Full, or paid off, in this cycle. */
  ready: boolean;
}
export interface WalkedCycle {
  /** Bills and minimum debt payments paid from pay. */
  fixed: number;
  debtPayments: number;
  living: number;
  /** Everything put in pots, and saved for none. */
  setAside: number;
  pots: ReadonlyMap<PotKey, WalkedPot>;
  /** Of `setAside`, still to put away this cycle, by pot. */
  toPut: ReadonlyMap<PotKey, number>;
  /** Left when every pot is ready. */
  spare: number;
  /** How far bills, debt payments, living money and what's already saved go past the pay. */
  short: number;
}
export interface Walked {
  cycles: WalkedCycle[];
  /** The cycle each pot is ready in, by its place; missing when it isn't by the last. */
  ready: ReadonlyMap<PotKey, number>;
}

/**
 * Each cycle: the pay, less its bills, the minimum debt payments and the living money. Then the set amounts, in order;
 * then what remains goes to the first unfinished pot with no set amount, and on to the next when that's full. With none
 * of those left it goes to the pots with a set amount, in order, but for one set to nothing. A cycle that can't pay its
 * bills and living money is short, and puts nothing away.
 */
export function walkCycles(order: readonly PotKey[], saving: readonly WalkPot[], owed: readonly WalkDebt[], cycles: readonly WalkCycle[]): Walked {
  const pots = new Map(saving.map((p) => [p.key, { ...p }]));
  const debts = new Map(owed.map((d) => [d.key, { ...d }]));
  const ready = new Map<PotKey, number>();
  const finished = (key: PotKey) => (pots.get(key)?.need ?? debts.get(key)?.balance ?? 0) <= NOTHING;

  const walked = cycles.map((c, i): WalkedCycle => {
    const opened = new Set(order.filter((key) => !finished(key)));
    let fixed = c.bills;
    let debtPayments = 0;
    for (const d of debts.values()) {
      if (i > 0 || !d.paidNow) addMonthInterest(d);
      const bill = c.debtBills.get(d.key);
      const paid = payOn(d, bill ?? (i === 0 ? d.dueNow : d.minimum));
      fixed += paid;
      debtPayments += paid;
    }
    for (const { pot, amount } of c.goalBills) {
      const g = pots.get(pot);
      const covered = Math.min(amount, g?.held ?? 0);
      fixed += amount - covered;
      if (g) { g.held -= covered; g.need = 0; }
    }

    const put = new Map<PotKey, number>();
    const fill = (key: PotKey, upTo: number): number => {
      const d = debts.get(key), p = pots.get(key);
      const took = d ? payOn(d, upTo) : p ? Math.max(0, Math.min(upTo, p.need)) : 0;
      if (p && !d) { p.need -= took; p.held += took; }
      if (took > 0) put.set(key, (put.get(key) ?? 0) + took);
      return took;
    };
    const already = [...c.already.values()].reduce((s, n) => s + n, 0) + c.savedElsewhere;
    const free = c.pay - fixed - c.living - already;
    let left = Math.max(0, free);
    for (const key of order) {
      const set = c.set.get(key);
      if (set !== undefined) left -= fill(key, Math.min(left, set - (c.already.get(key) ?? 0)));
    }
    const rest = [...order.filter((key) => !c.set.has(key)), ...order.filter((key) => (c.set.get(key) ?? 0) > 0)];
    for (const key of rest) left -= fill(key, left);

    for (const key of opened) if (finished(key)) ready.set(key, i);
    const after = new Map<PotKey, WalkedPot>();
    for (const key of new Set([...order, ...c.already.keys()])) {
      const amount = (c.already.get(key) ?? 0) + (put.get(key) ?? 0);
      if (!opened.has(key) && amount <= 0) continue;
      after.set(key, { amount, balance: debts.get(key)?.balance ?? pots.get(key)?.held ?? 0, ready: finished(key) });
    }
    return {
      fixed, debtPayments, living: c.living,
      setAside: already + [...put.values()].reduce((s, n) => s + n, 0),
      pots: after, toPut: put,
      spare: left > NOTHING ? left : 0,
      short: free < -NOTHING ? -free : 0,
    };
  });
  return { cycles: walked, ready };
}
