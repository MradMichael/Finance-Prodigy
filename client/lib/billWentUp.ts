// Bill went up (docs/plans/bill-went-up.md): whether a recurring bill's last payment cost more than the one before.
// Reads the bill's confirmed payments only; nothing here writes.
import { isMissing } from "./amount";
import { roundMoney, type StoredRecurring, type StoredTransaction } from "./localData";

export interface BillRise {
  /** The newest payment, in the bill's currency. */
  last: number;
  /** The payment before it. */
  before: number;
  /** How much more the newest cost. */
  up: number;
}

/**
 * The bill's last two payments when the newest cost more, else null. A payment is a live entry linked to the bill
 * (not detached with a null cycle date), with an amount, in the bill's currency; entries for one cycle add up.
 */
export function billWentUp(r: StoredRecurring, transactions: readonly StoredTransaction[]): BillRise | null {
  const byCycle = new Map<string, number>();
  for (const t of transactions) {
    if (t.recurringId !== r.id || t.cycleDate === null || t.deletedAt != null) continue;
    if (isMissing(t.amount) || (t.currency ?? "USD") !== (r.currency ?? "USD")) continue;
    const key = t.cycleDate ?? t.date;
    byCycle.set(key, (byCycle.get(key) ?? 0) + (t.amount as number));
  }
  if (byCycle.size < 2) return null;
  const [lastKey, beforeKey] = [...byCycle.keys()].sort().reverse();
  const last = roundMoney(byCycle.get(lastKey)!);
  const before = roundMoney(byCycle.get(beforeKey)!);
  const up = roundMoney(last - before);
  return up >= 0.01 ? { last, before, up } : null;
}
