/**
 * docs/plans/other-devices-sign-out.md: the password was changed or reset on another device. The server refuses this
 * device's old one, so the session here ends: the data key leaves the tab, and the fingerprint's saved key goes. What's
 * stored on the device stays, locked as it was. The new password brings it up to date, and the old one still opens it.
 */
import { signOut, type Session } from "./auth";
import { forgetDeviceUnlockFor } from "./deviceUnlock";
import { clearPhoneReminders } from "./phoneReminders";
import { lastSyncKey } from "./syncBase";
import { isSyncRefused, isBackupSealedElsewhere } from "./syncRefused";
import { later } from "./words";

/** A draft for the owner's word. */
export const SIGNED_OUT_ELSEWHERE = later("Your password was changed, so ESSA signed you out here. Sign in with the new one. Everything saved on this device is still here.");

const NOTE = "essa_signed_out_elsewhere";

/**
 * Ends the session of a device the server just refused; false when it isn't that case, and the page's own notice stands:
 * - a device that never synced this account (its password was never the account's here);
 * - a stop that is only about an encrypted copy;
 * - a stop this device couldn't keep: signed in again, it would ask the server again, and each refusal counts.
 */
export function signOutRefusedDevice(session: Session): boolean {
  if (!isSyncRefused(session.userId) || isBackupSealedElsewhere(session.userId)) return false;
  try { if (localStorage.getItem(lastSyncKey(session.userId)) === null) return false; } catch { return false; }
  signOut();
  forgetDeviceUnlockFor(session.email);
  void clearPhoneReminders();
  try { sessionStorage.setItem(NOTE, session.email); } catch { /* the sign-in page then says nothing */ }
  return true;
}

/** For the sign-in page, once: the address that was signed out. */
export function takeSignedOutNote(): string | null {
  try {
    const email = sessionStorage.getItem(NOTE);
    sessionStorage.removeItem(NOTE);
    return email;
  } catch { return null; }
}
