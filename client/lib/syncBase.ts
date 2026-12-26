// What this device's next upload is built on (lib/syncService.ts). Its own module, so Profile's import of it is real
// wherever a test replaces the sync module.
import { clearSeen } from "./syncSeen";

/** A base older than any server copy: the server refuses it whenever it holds one (409), so the push merges first. */
export const FIRST_PUSH_BASE = "1970-01-01T00:00:00.000Z";
export const lastSyncKey = (userId: string) => `essa_last_sync_${userId}`;

/**
 * A file was restored on this device alone (docs/plans/import-replaces-backup.md): what it holds isn't built on the
 * server's copy any more, so its next upload meets the merge instead of replacing that copy. The key stays, since it also
 * says this device has synced.
 */
export function forgetSyncBase(userId: string): void {
  try {
    if (localStorage.getItem(lastSyncKey(userId)) !== null) localStorage.setItem(lastSyncKey(userId), FIRST_PUSH_BASE);
    clearSeen(userId);
  } catch { /* storage refused: the last sync stays as it was */ }
}
