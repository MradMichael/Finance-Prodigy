import { later } from "./words";
/**
 * SEC-07 amended (owner, session 26, item 2; merged in session 28): a push or
 * pull refused for its credentials stops this device's automatic server
 * requests until the person signs in again here. Every refused request counts
 * toward the account's lock (server/src/lib/accountLimit.ts), so a device left
 * retrying with a password changed on another device would lock the account
 * for every device. Kept per account in localStorage, so a reload doesn't
 * retry. Only a sign-in or recovery the SERVER accepted clears it (lib/auth.ts;
 * owner, session 27): a local sign-in with the old password never does.
 */
const PREFIX = "essa_sync_refused_";

/** What the dashboard says while stopped (the owner's wording, session 27). */
export const SYNC_REFUSED_MESSAGE = later("Backup has stopped on this device: the server didn't accept this device's password. If you changed your password on another device, sign in here with the new one. Your data on this device is safe."); // the owner's words (session 27)

export function isSyncRefused(userId: string | null | undefined): boolean {
  if (!userId) return false;
  try { return localStorage.getItem(PREFIX + userId) !== null; } catch { return false; }
}

export function markSyncRefused(userId: string, now: Date = new Date()): void {
  try { localStorage.setItem(PREFIX + userId, now.toISOString()); } catch { /* the page still holds the stop until it's reloaded */ }
}

export function clearSyncRefused(userId: string): void {
  try { localStorage.removeItem(PREFIX + userId); localStorage.removeItem(SEALED + userId); } catch { /* nothing was kept */ }
}

// Encrypted server backup (owner, 23 Dec 2026; docs/plans/encrypted-backup.md): the same stop, for a device that can't
// open (or would overwrite) the encrypted copy because it has no backup key yet. Marked as well, so the dashboard says
// that and not the password sentence. A sign-in the server accepts clears both (clearSyncRefused).
const SEALED = "essa_backup_sealed_";
/** What the dashboard says when the backup on the server is encrypted and this device can't open it (a draft). */
export const SEALED_ELSEWHERE_MESSAGE = later("Backup has stopped on this device: your backup is now encrypted, and this device needs your password once to open it. Sign out and sign in again here. Your data on this device is safe.");

export function markBackupSealedElsewhere(userId: string, now: Date = new Date()): void {
  try { localStorage.setItem(SEALED + userId, now.toISOString()); localStorage.setItem(PREFIX + userId, now.toISOString()); } catch { /* the page holds the stop until reloaded */ }
}

export function isBackupSealedElsewhere(userId: string | null | undefined): boolean {
  if (!userId) return false;
  try { return localStorage.getItem(SEALED + userId) !== null; } catch { return false; }
}

/** A sign-in on this device (a local one too) lifts a stop that was only for the encrypted copy: it can open it now. */
export function clearBackupSealedStop(userId: string): void {
  if (!isBackupSealedElsewhere(userId)) return;
  try { localStorage.removeItem(SEALED + userId); localStorage.removeItem(PREFIX + userId); } catch { /* nothing was kept */ }
}

// docs/plans/change-password.md: the password was changed on this device. A tab still open with the old one can set the
// stop afterwards, though this device's own password is right. Its next sign-in then asks the server, once per change, so
// a device whose password really is out of date still sends nothing.
const CHANGED_HERE = "essa_password_changed_";

export function markPasswordChangedHere(userId: string, now: Date = new Date()): void {
  try { localStorage.setItem(CHANGED_HERE + userId, now.toISOString()); } catch { /* the stop then waits for a sign-in the server accepts */ }
}

export function stopMayBeFromOldTab(userId: string): boolean {
  try { return isSyncRefused(userId) && localStorage.getItem(CHANGED_HERE + userId) !== null; } catch { return false; }
}

export function forgetPasswordChangedHere(userId: string): void {
  try { localStorage.removeItem(CHANGED_HERE + userId); } catch { /* nothing was kept */ }
}
