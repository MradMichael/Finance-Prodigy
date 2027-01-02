/**
 * Debt payoff simulation — Snowball vs Avalanche, run client-side so the
 * comparison can be shown without a server round trip. Referentially
 * transparent (same inputs always produce the same output) but not
 * side-effect-free in the literal sense: simulateDebtPayoff below keeps a
 * small in-memory result cache, since it's called from computeDashboard()
 * on every keystroke in the UI (any field edit re-derives the whole
 * dashboard) and this is by far the most expensive computation in that
 * path — up to MAX_PAYOFF_MONTHS month-iterations, twice (AVALANCHE +
 * SNOWBALL), for a field edit (e.g. the account name) that didn't change
 * anything the simulation actually depends on. Originally ported from a
 * server-side financial engine that has since been removed (it was
 * unreachable — the client never called it); this is now the only
 * implementation.
 */

import { roundMoney } from "./localData";
import { dollars } from "./figures";
import { currentLanguage, t } from "./words";

// This file already had the right instinct -- round settled outputs
// (monthlyCommitment, totalInterest, the cache fingerprint), never the raw
// balance mid-loop -- before "Option B" gave it a name. Now uses the one
// shared implementation instead of its own local copy (see localData.ts).

// Hard ceiling on the month-by-month simulation loop below -- 50 years.
// Load-bearing, not just a defensive backstop: see the comment at the
// loop's exit check for why a payment that's merely slow (not
// non-amortizing) can legitimately run this all the way out.
const MAX_PAYOFF_MONTHS = 600;

export interface DebtInput {
  id: string;
  name: string;
  balance: number;
  aprPct: number;
  minimumPayment: number;
}

export interface PayoffPlan {
  strategy: "SNOWBALL" | "AVALANCHE";
  feasible: boolean;
  months: number;
  debtFreeDate: string | null;
  totalInterest: number;
  monthlyCommitment: number;
  warning?: string;
}

// Clamp to the target month's actual last day instead of letting
// Date.setMonth overflow into the following month — the same bug already
// fixed in localData.ts's nextOccurrence: a naive d.setMonth(d.getMonth()+1)
// on Jan 31 lands on March 3 (Feb only has 28/29 days), which would show a
// debt-free date a full month later than it actually is.
export function addMonths(date: Date, months: number): Date {
  const targetDay = date.getDate();
  const candidate = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const daysInTargetMonth = new Date(candidate.getFullYear(), candidate.getMonth() + 1, 0).getDate();
  candidate.setDate(Math.min(targetDay, daysInTargetMonth));
  candidate.setHours(date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds());
  return candidate;
}

/** One month's interest on a debt, added to what's owed. Shared with the year plan (lib/yearPlan.ts). */
export function addMonthInterest(d: { balance: number; aprPct: number }): number {
  if (d.balance <= 0) return 0;
  const interest = (d.balance * d.aprPct) / 1200;
  d.balance += interest;
  return interest;
}

/** Pays up to `amount` on a debt, never more than what's owed, and says how much it took. Shared with the year plan. */
export function payOn(d: { balance: number }, amount: number): number {
  const pay = Math.max(0, Math.min(amount, d.balance));
  d.balance -= pay;
  return pay;
}

/**
 * Simulates monthly amortization. The monthly commitment stays CONSTANT
 * (sum of original minimums + extra): when a debt closes, its freed
 * minimum automatically rolls into the next target — the rollover effect
 * that makes both strategies accelerate over time. For the first
 * `extraAfter` months the commitment is the minimums alone: the extra
 * goes somewhere else first.
 *
 *   SNOWBALL  → targets sorted by smallest balance (quick wins)
 *   AVALANCHE → targets sorted by highest APR (least total interest)
 */
function runSimulation(
  debts: DebtInput[],
  extraMonthly: number,
  strategy: "SNOWBALL" | "AVALANCHE",
  start: Date,
  extraAfter: number,
): PayoffPlan {
  const live = debts.filter((d) => d.balance > 0).map((d) => ({ ...d, paid: false }));
  // Sum only debts still owed — a caller can pass already-paid-off debts
  // (balance 0, kept for history) whose minimumPayment wasn't cleared, and
  // those shouldn't count toward a monthly commitment that no longer exists.
  const minimums = live.reduce((s, d) => s + d.minimumPayment, 0);
  const monthlyCommitment = roundMoney(minimums + extraMonthly);

  const base: PayoffPlan = {
    strategy, feasible: true, months: 0,
    debtFreeDate: start.toISOString(),
    totalInterest: 0, monthlyCommitment,
  };
  if (live.length === 0) return base;

  /** Why the full payment wouldn't bring the balances down, as they stand when it starts; null when it would. */
  const stuck = (): string | null => {
    const firstInterest = live.reduce((s, d) => s + (d.balance * d.aprPct) / 1200, 0);
    if (monthlyCommitment > firstInterest) return null;
    // firstInterest is only ever 0 here when every remaining debt is 0% APR
    // -- there's no interest to outpace, so "balances would grow" is simply
    // false; a $0 commitment just means the balance never moves either way.
    return firstInterest > 0
      ? t("Current payments don't cover monthly interest. Balances would grow.")
      : t("Current payments are {zero}, so balances won't go down on their own (though at 0% interest, they won't grow either).", { zero: dollars(0) });
  };

  const sorter =
    strategy === "SNOWBALL"
      ? (a: DebtInput, b: DebtInput) => a.balance - b.balance
      : (a: DebtInput, b: DebtInput) => b.aprPct - a.aprPct;

  // AVALANCHE sorts by aprPct, which is static for the whole simulation —
  // sort once up front instead of re-sorting on every one of up to 600
  // month-iterations. SNOWBALL sorts by balance, which genuinely changes
  // every month, so it still needs a fresh sort each pass.
  const staticOrder = strategy === "AVALANCHE";
  if (staticOrder) live.sort(sorter);

  let month = 0;
  let totalInterest = 0;

  while (live.some((d) => d.balance > 0.005) && month < extraAfter + MAX_PAYOFF_MONTHS) {
    const warning = month === extraAfter ? stuck() : null;
    if (warning !== null) return { ...base, feasible: false, months: -1, debtFreeDate: null, warning };
    month++;
    let budget = month > extraAfter ? monthlyCommitment : minimums;

    for (const d of live) {
      totalInterest += addMonthInterest(d);
      budget -= payOn(d, d.minimumPayment);
    }

    // AVALANCHE: `live` is already APR-sorted and filter() preserves order,
    // so no re-sort needed. SNOWBALL: balances shift every month, so this
    // genuinely needs a fresh sort each pass.
    const targets = staticOrder
      ? live.filter((d) => d.balance > 0)
      : live.filter((d) => d.balance > 0).sort(sorter);
    for (const d of targets) {
      if (budget <= 0) break;
      budget -= payOn(d, budget);
    }

    for (const d of live) {
      if (d.balance <= 0.005) d.balance = 0;
    }
  }

  // The loop above can also exit because MAX_PAYOFF_MONTHS was hit, not
  // because every debt actually reached zero — a commitment that's only
  // marginally above interest amortizes so slowly it never finishes within
  // 50 years. Reporting feasible:true with a concrete "debt-free" date in
  // that case would be presenting a wrong payoff date as a real one.
  //
  // This is a real, regularly-exercised exit path, not just a defensive
  // backstop for a pathological input: for ANY debt where the payment
  // covers at least the interest, the balance is strictly decreasing each
  // month (a standard geometric amortization curve), so it always crosses
  // the payoff threshold in *some* finite number of months — the loop
  // hitting the cap means that number is genuinely > 600 (>50 years), a
  // real "too slow to be useful," not a numerical artifact. The one input
  // that would make balance NOT decrease (payment below interest) is
  // caught separately above, before this loop ever runs. Floating-point
  // precision specifically is not a realistic way to get stuck here either
  // — the 0.005 exit threshold is many orders of magnitude larger than
  // where float representation error actually lives (~1e-16 relative), so
  // a balance is always comfortably past this check, one way or the other,
  // long before precision could matter.
  if (live.some((d) => d.balance > 0)) {
    return {
      ...base, feasible: false, months: -1, debtFreeDate: null,
      warning: t("This payment amount is too slow to project a payoff date within 50 years. Try increasing the monthly commitment."),
    };
  }

  return {
    ...base,
    months: month,
    debtFreeDate: addMonths(start, month).toISOString(),
    totalInterest: roundMoney(totalInterest),
  };
}

// Small MRU cache — a handful of recent (strategy, inputs) combinations is
// enough to absorb "user is editing an unrelated field" without the
// simulation re-running, while staying bounded (no unbounded growth across
// a long session).
const CACHE_SIZE = 8;
const cache: { key: string; result: PayoffPlan }[] = [];

function fingerprint(debts: DebtInput[], extraMonthly: number, strategy: string, start: Date, extraAfter: number): string {
  // Only the fields runSimulation actually reads. Day-granularity (not full
  // ISO/time) is deliberate: the only consumer of debtFreeDate is dateFmt(),
  // which formats DD-MM-YYYY and drops time-of-day, so two calls within the
  // same calendar day always produce an identical displayed result anyway.
  const debtsKey = debts.map((d) => `${d.id}:${roundMoney(d.balance)}:${d.aprPct}:${d.minimumPayment}`).join("|");
  // AUD-08 (external audit, 2026-08-28): "same calendar day" above means
  // the user's own LOCAL day -- toISOString() gives the UTC one, which for
  // this app's own UTC+ audience (e.g. Beirut: UTC+2 in winter, UTC+3 in summer) can silently serve a
  // stale cached plan across a real local-midnight boundary (two calls
  // straddling local midnight can still land on the same UTC calendar day).
  const dayKey = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
  return `${currentLanguage()}|${strategy}|${dayKey}|${extraAfter}|${roundMoney(extraMonthly)}|${debtsKey}`;
}

/** `extraAfter`: how many months only the minimums are paid, before `extraMonthly` joins them. `months` counts from `start`. */
export function simulateDebtPayoff(
  debts: DebtInput[],
  extraMonthly = 0,
  strategy: "SNOWBALL" | "AVALANCHE" = "AVALANCHE",
  start: Date,
  extraAfter = 0,
): PayoffPlan {
  const key = fingerprint(debts, extraMonthly, strategy, start, extraAfter);
  const hit = cache.find((e) => e.key === key);
  if (hit) return hit.result;

  const result = runSimulation(debts, extraMonthly, strategy, start, extraAfter);
  cache.unshift({ key, result });
  if (cache.length > CACHE_SIZE) cache.length = CACHE_SIZE;
  return result;
}
