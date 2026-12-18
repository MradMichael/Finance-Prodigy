import { countedTransactions, makeToUSDOn, paydayOf, type CountedTransaction, type LocalFinancials } from "./localData";
import { currentCycleKey, isInCycle } from "./period";

/**
 * The goal payments made this period. Two tiers, in this order:
 *
 *   1. goalId, the key buildGoalContributionTx stamps. Survives a rename of the transaction, of the goal, and any
 *      future translation of the description.
 *   2. the "Goal:" prefix, for rows written before the key existed. This tier is PERMANENT and the literal is
 *      stored-data format, not copy: nothing distinguishes an older contribution from any other Savings row except
 *      that sentence, so dropping it would silently zero every existing account's contribution history.
 *
 * The cost of tier 2, accepted deliberately and pinned by a test: a user-typed Savings row beginning "Goal:" is
 * counted. Dropping real history is the worse of the two errors.
 */
// TODO 152, PR B: a payment whose amount is missing is left out of this sum and its count.
export function goalPaymentsThisPeriod(data: LocalFinancials, now: Date): CountedTransaction[] {
  const startDay = paydayOf(data);
  const prefix = currentCycleKey(now, startDay);
  return countedTransactions(data.transactions ?? []).filter(
    (t) => t.bucket === "SAVINGS" && isInCycle(t.date, prefix, startDay)
      && (t.goalId !== undefined || t.description.startsWith("Goal:")),
  );
}

/**
 * What was paid toward goals this period, in USD. A contribution is in its own goal's currency, so each is converted
 * before summing, at the rate on the day it was paid, like every other amount that moved; a currency with no rate
 * that day is left out (0).
 */
export function paidTowardGoalsUSD(data: LocalFinancials, now: Date): number {
  const toUSDOn = makeToUSDOn(data);
  return goalPaymentsThisPeriod(data, now).reduce((s, t) => s + toUSDOn(t.amount, t.currency, t.date), 0);
}
