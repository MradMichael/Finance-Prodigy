// Import from file with backup on (docs/plans/import-replaces-backup.md): the file replaces this device's data, the backup
// and, through the deletions it records, the person's other devices. Asked for once, after looking at what would go.
import {
  canReadCopy, DATA_UNREADABLE, DEFAULT_DATA, DELETED_COLLECTIONS, deletedKeySet, isFromNewerVersion, itemKeysByCollection, keepUnreadableRecord,
  migrateIfOlder, saveData, type LocalFinancials,
} from "./localData";
import { pullFromServer, pushToServer, recordRestoreStored, NEWER_BACKUP_MESSAGE, OUTDATED_BUILD_MESSAGE } from "./syncService";
import { FIRST_PUSH_BASE } from "./syncBase";
import { restoreOverBackup } from "./syncMerge";
import { saveSeen } from "./syncSeen";
import { syncStopText } from "./appUpdate";
import { said, t, tn } from "./words";

export type RestoreResult =
  | { kind: "cancelled" }
  | { kind: "refused"; text: string }
  /** On this device. `notYet`: why the backup isn't replaced yet; the next opening does it. */
  | { kind: "restored"; syncedAt?: string; notYet?: string };

/** What the file doesn't hold: entries, and everything else a person keeps (accounts, bills, goals, closes...). */
type LeftOut = { entries: number; others: number };

function leftOutOf(file: LocalFinancials, held: (LocalFinancials | null)[], deleted: LocalFinancials): LeftOut {
  const live = (d: LocalFinancials) => itemKeysByCollection({ ...d, transactions: (d.transactions ?? []).filter((t) => t.deletedAt == null && t.purgedAt == null) });
  const kept = live(file);
  const have = held.flatMap((d) => (d ? [live(d)] : []));
  const out: LeftOut = { entries: 0, others: 0 };
  for (const c of DELETED_COLLECTIONS) {
    const inFile = new Set(kept[c]), already = deletedKeySet(deleted.deletedKeys?.[c], deleted.revivedKeys?.[c]);
    const n = new Set(have.flatMap((d) => d[c]).filter((k) => !inFile.has(k) && !already.has(k))).size;
    if (c === "transactions") out.entries += n; else out.others += n;
  }
  return out;
}

/** The question (a draft). */
export function restoreQuestion({ entries, others }: LeftOut): string {
  const goes = entries && others
    ? t("{entries} and {others} that aren't in the file will be removed.", { entries: tn(entries, "{n} entry", "{n} entries"), others: tn(others, "{n} other item", "{n} other items") })
    : entries ? tn(entries, "{n} entry that isn't in the file will be removed.", "{n} entries that aren't in the file will be removed.")
    : others ? tn(others, "{n} other item that isn't in the file will be removed.", "{n} other items that aren't in the file will be removed.")
    : t("Everything you have now is also in the file.");
  return [
    t("Restore this file? It replaces your data on this device, in your backup and on your other devices."),
    `${goes} ${t("Anything changed since the file was saved goes back to how it was.")}`,
    t("To keep a copy of what you have now, press Cancel and use Download my data first."),
  ].join("\n\n");
}

/**
 * `current` is this device's data, or null when it can't be read; `choice` holds its backup choice either way. Throws what
 * the store throws, with nothing changed. A file that isn't an account's copy throws DATA_UNREADABLE.
 */
export async function restoreFileEverywhere({ userId, email, current, choice, file: raw, ask }: {
  userId: string; email: string; current: LocalFinancials | null; choice: Pick<LocalFinancials, "syncChoice">;
  file: LocalFinancials; ask: (question: string) => boolean;
}): Promise<RestoreResult> {
  if (isFromNewerVersion(raw)) return { kind: "refused", text: t("That file was saved by a newer version of ESSA, so nothing was changed. Reload ESSA to update it, then try again.") };
  if (!canReadCopy(raw)) throw new Error(DATA_UNREADABLE);
  const there = await pullFromServer(email, { timeoutMs: 45_000 }); // the server may be waking up
  if (!there.ok && !there.notFound) {
    return { kind: "refused", text: `${said(there.error)} ${t("Nothing was changed. With backup on, a restored file replaces your backup too. To restore it on this device only, turn backup off first.")}` };
  }
  if (there.ok && isFromNewerVersion(there.data)) return { kind: "refused", text: syncStopText("newer", NEWER_BACKUP_MESSAGE) };
  const server = there.ok ? migrateIfOlder(there.data) : null;
  const file = migrateIfOlder(raw);
  const here = current ?? ({ ...DEFAULT_DATA, ...choice } as LocalFinancials);
  const { restored, before } = restoreOverBackup(here, server, file);
  if (!ask(restoreQuestion(leftOutOf(file, [current, server], before)))) return { kind: "cancelled" };

  if (!current) await keepUnreadableRecord(userId); // the original stays, as with every restore
  await saveData(restored, userId);
  // What's stored here was made against the copy just read, so that's the last sync until the upload lands.
  if (there.ok && server) { await saveSeen(userId, server); recordRestoreStored(userId, there.syncedAt); }
  const sent = await pushToServer(email, restored, { allowEmptyOverwrite: true, baseSyncedAt: there.ok ? there.syncedAt : FIRST_PUSH_BASE });
  if (sent.ok) return { kind: "restored", syncedAt: sent.syncedAt };
  const why = sent.newerVersion ? syncStopText("newer", NEWER_BACKUP_MESSAGE) : sent.outdatedBuild ? syncStopText("outdated", OUTDATED_BUILD_MESSAGE) : said(sent.error ?? "");
  return { kind: "restored", notYet: why };
}
