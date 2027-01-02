// A backup on the server that ESSA can't read (docs/plans/damaged-backup-kept.md). A read that finds one marks the account
// on this device, and nothing is uploaded while the mark stands (syncService's pushToServer): the copy may be the only
// trace of what another device sent, so only the person replaces it. A read that opens the copy, or finds none, takes the
// mark off. Its own module, so Home's import of it is real wherever a test replaces the sync module.
import { later } from "./words";
const PREFIX = "essa_backup_damaged_";
const unsaved = new Set<string>(); // marks storage refused, held while the page is open

/** What a read says when the copy arrived but isn't an account ESSA can read. */
export const BACKUP_NOT_READ = later("ESSA couldn't read your backup on the server. It's still there, unchanged.");
/** What Home and Profile say while nothing is uploaded, with the way out (a draft). */
export const BACKUP_DAMAGED_STOP = later("ESSA can't read your backup on the server, so this device has stopped uploading to it. The backup is still there, unchanged, and your data on this device is safe. To replace it with this device's data, open Profile, turn backup off and choose to delete the server copy, then turn it on again.");

export function markBackupDamaged(userId: string, now: Date = new Date()): void {
  try { localStorage.setItem(PREFIX + userId, now.toISOString()); } catch { unsaved.add(userId); }
}

export function isBackupDamaged(userId: string | null | undefined): boolean {
  if (!userId) return false;
  if (unsaved.has(userId)) return true;
  try { return localStorage.getItem(PREFIX + userId) !== null; } catch { return false; }
}

export function clearBackupDamaged(userId: string): void {
  unsaved.delete(userId);
  try { localStorage.removeItem(PREFIX + userId); } catch { /* nothing was kept */ }
}
