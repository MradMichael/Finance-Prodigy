// Deleted goals, debts, bills, trips, assets, tracked balances and loans are kept 30 days, as entries are
// (docs/plans/four-from-the-audit.md, 4). Deleting still removes the item from its list, so no figure and no screen reads
// it, and still records the deletion, so other devices remove it too. The copy kept beside that record is what Transactions'
// Recently deleted puts back. It's part of the account's data: encrypted and synced with the rest.
import {
  DELETED_TRANSACTION_RETENTION_DAYS, deletedKeySet, edited, recordDeletion, restoreGeneration,
  type DeletedItem, type DeletedKeys, type KeptCollection, type LocalFinancials, type RevivedKeys, type StoredTransaction,
} from "./localData";
import { tieBreak } from "./canonical";
import { t } from "./words";

/** What each kind is called where the kept ones are listed. */
export const KIND_NAME: Readonly<Record<KeptCollection, string>> = {
  get goals() { return t("Goal"); }, get debts() { return t("Debt"); }, get recurring() { return t("Recurring bill"); }, get trips() { return t("Trip"); },
  get assets() { return t("Asset"); }, get trackedBalances() { return t("Tracked balance"); }, get moneyLent() { return t("Money you lent"); },
};
/** Said when asking whether to delete one. */
export const kept30Days = () => t("You can put it back for 30 days: Transactions, Recently deleted.");

const instant = (iso: string) => new Date(iso).getTime();
const same = (a: DeletedItem, b: Pick<DeletedItem, "collection" | "key">) => a.collection === b.collection && a.key === b.key;
const listOf = (d: LocalFinancials, c: KeptCollection) => (d[c] ?? []) as { id: string }[];
const some = (list: DeletedItem[]) => (list.length > 0 ? list : undefined);

/** The kept copies not older than 30 days: the same list when none is, undefined when none is left. */
export function unexpiredDeleted(list: DeletedItem[] | undefined, now: Date = new Date()): DeletedItem[] | undefined {
  const oldest = now.getTime() - DELETED_TRANSACTION_RETENTION_DAYS * 86_400_000;
  const left = (list ?? []).filter((x) => instant(x.deletedAt) >= oldest);
  return left.length === (list ?? []).length ? list : some(left);
}

/** The ones that can be put back, the latest deleted first. */
export function restorable(d: LocalFinancials, now: Date = new Date()): DeletedItem[] {
  return (unexpiredDeleted(d.recentlyDeleted, now) ?? [])
    .filter((x) => x.item != null && !listOf(d, x.collection).some((i) => i.id === x.key))
    .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

/** Deletes one item and keeps it for 30 days. */
export function deleteItem(d: LocalFinancials, collection: KeptCollection, key: string, now: Date = new Date()): LocalFinancials {
  const item = listOf(d, collection).find((i) => i.id === key);
  if (!item) return d;
  const at = now.toISOString();
  const bill = collection === "recurring" ? detachPayments(d.transactions ?? [], key, at) : null;
  const kept: DeletedItem = { collection, key, deletedAt: at, item, ...(bill?.payments.length ? { payments: bill.payments } : {}) };
  return {
    ...d,
    ...(bill ? { transactions: bill.transactions } : {}),
    [collection]: listOf(d, collection).filter((i) => i.id !== key),
    deletedKeys: recordDeletion(d, collection, key, now),
    recentlyDeleted: [...(unexpiredDeleted(d.recentlyDeleted, now) ?? []).filter((x) => !same(x, { collection, key })), kept],
  };
}

/**
 * 2.4.35: every entry confirmed against a deleted bill would keep a dangling recurringId and cycleDate. Both are detached,
 * as the edit form's own Detach does (cycleDate: null; recurringId has no sentinel need, so undefined). The entry is
 * real spending and stays. 2.4.126: an extra payment's link too; it never settled a cycle, so it gets no cycleDate
 * sentinel. `payments` is what each one was linked to, so putting the bill back doesn't ask for paid cycles again.
 */
function detachPayments(transactions: StoredTransaction[], id: string, at: string): { transactions: StoredTransaction[]; payments: NonNullable<DeletedItem["payments"]> } {
  const payments: NonNullable<DeletedItem["payments"]> = [];
  const out = transactions.map((t) => {
    const paid = t.recurringId === id, extra = t.extraForRecurringId === id;
    if (!paid && !extra) return t;
    payments.push({ id: t.id, ...(paid ? { paid: true as const, ...(t.cycleDate !== undefined ? { cycleDate: t.cycleDate } : {}) } : {}), ...(extra ? { extra: true as const } : {}) });
    return { ...t, ...(paid ? { recurringId: undefined, cycleDate: null } : {}), ...(extra ? { extraForRecurringId: undefined } : {}), updatedAt: at };
  });
  return { transactions: out, payments };
}

/** Each detached payment back on its bill, unless it was linked to another one or its contents were removed since. */
function attachPayments(transactions: StoredTransaction[], kept: DeletedItem, at: string): StoredTransaction[] {
  const byId = new Map((kept.payments ?? []).map((p) => [p.id, p]));
  if (byId.size === 0) return transactions;
  return transactions.map((t) => {
    const p = byId.get(t.id);
    if (!p || t.purgedAt != null || t.recurringId != null || t.extraForRecurringId != null) return t;
    return {
      ...t, updatedAt: at,
      ...(p.paid ? { recurringId: kept.key, cycleDate: p.cycleDate } : {}), // none and null mean different things: see cycleDate
      ...(p.extra ? { extraForRecurringId: kept.key } : {}),
    };
  });
}

/**
 * Puts a deleted item back: a revival at the next restore generation, as undeleteTransaction does for an entry, so it wins
 * over the deletion every other device holds. Counted as an edit, made now.
 */
export function restoreItem(d: LocalFinancials, collection: KeptCollection, key: string, now: Date = new Date()): LocalFinancials {
  const kept = restorable(d, now).find((x) => same(x, { collection, key }));
  if (!kept) return d;
  const at = now.toISOString();
  return {
    ...d,
    ...(kept.payments ? { transactions: attachPayments(d.transactions ?? [], kept, at) } : {}),
    [collection]: [...listOf(d, collection), edited(kept.item!, at)],
    revivedKeys: { ...(d.revivedKeys ?? {}), [collection]: { ...(d.revivedKeys?.[collection] ?? {}), [key]: restoreGeneration(d) + 1 } },
    recentlyDeleted: some((d.recentlyDeleted ?? []).filter((x) => !same(x, kept))),
  };
}

/** "Delete permanently": the copy goes at once. A mark stays until its 30 days end, so a device that still has the copy drops it. */
export function forgetItem(d: LocalFinancials, collection: KeptCollection, key: string, now: Date = new Date()): LocalFinancials {
  return {
    ...d,
    recentlyDeleted: d.recentlyDeleted?.map((x) => (same(x, { collection, key }) ? { collection, key, deletedAt: x.deletedAt, forgottenAt: now.toISOString() } : x)),
  };
}

/**
 * Both devices' kept copies, after their deletion records are merged: one per item, "Delete permanently" first, then the
 * later deletion. Left out: an item that isn't deleted any more (put back on either device), one past its 30 days, and any
 * deleted before "Reset all data" ran, which clears them. A clock decides only how long a copy can be put back.
 */
export function mergeRecentlyDeleted(
  a: Pick<LocalFinancials, "recentlyDeleted" | "resetAt">, b: Pick<LocalFinancials, "recentlyDeleted" | "resetAt">,
  deletedKeys: DeletedKeys | undefined, revivedKeys: RevivedKeys | undefined, now: Date,
): DeletedItem[] | undefined {
  const reset = Math.max(...[a.resetAt, b.resetAt].map((r) => (r ? instant(r) : -Infinity)));
  const byKey = new Map<string, DeletedItem>();
  for (const x of [...(a.recentlyDeleted ?? []), ...(b.recentlyDeleted ?? [])]) {
    if (instant(x.deletedAt) <= reset || !deletedKeySet(deletedKeys?.[x.collection], revivedKeys?.[x.collection]).has(x.key)) continue;
    const k = `${x.collection}|${x.key}`, seen = byKey.get(k);
    byKey.set(k, seen ? pick(seen, x) : x);
  }
  const all = [...byKey.values()].sort((x, y) => x.deletedAt.localeCompare(y.deletedAt) || x.key.localeCompare(y.key));
  return unexpiredDeleted(some(all), now);
}

function pick(x: DeletedItem, y: DeletedItem): DeletedItem {
  if (x.deletedAt !== y.deletedAt) return x.deletedAt > y.deletedAt ? x : y;
  if ((x.forgottenAt != null) !== (y.forgottenAt != null)) return x.forgottenAt != null ? x : y;
  return tieBreak(x, y);
}
