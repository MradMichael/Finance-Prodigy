// TODO 142 (AUDIT 2.4.190; plan B, owner-approved 2026-11-29/30): what a sign-out asks before it goes, and the upload it
// makes. Signing out never clears the account's data on this device; what it would drop is the upload, until this device
// signs in again. The flow is components/useSignOut.tsx.
import { syncAllowed, isFromNewerVersion, type LocalFinancials } from "./localData";
import { pushToServer, mergeAndPush } from "./syncService";
import { loadSeen, seenOf, sameSeen } from "./syncSeen";
import { isSyncRefused, markSyncRefused } from "./syncRefused";
import { t } from "./words";

/** The owner's words, B-S1 to B-S6 (2026-11-29); B-S7 with its button, and B-S8 (TODO 149, 2026-12-01; B-S8 reworded by the owner 2026-12-04: it says how long the changes stay only here). */
export const SIGN_OUT = {
  get backingUp() { return t("Backing up your last changes before you sign out."); },
  get signOutNow() { return t("Sign out now"); },
  get failed() { return t("Your last changes couldn't be backed up. They stay only on this device until you sign in here again."); },
  get tryAgain() { return t("Try again"); },
  get stay() { return t("Stay signed in"); },
  get ifNow() { return t("If you sign out now, your last changes stay only on this device until you sign in here again."); },
  get backedUp() { return t("Your last changes are backed up."); },
  get signOut() { return t("Sign out"); },
  get refused() { return t("Your last changes couldn't be backed up: the server didn't accept this device's password, which may have been changed on another device. They stay only on this device until you sign in here with the new password."); },
};

/**
 * Whether this copy holds something this device's last backup doesn't. Never with backup off, undecided, or a copy
 * from newer code: there's no upload to wait for. TODO 149 (F2): a refused password doesn't answer for it; the flow
 * asks this first, then says B-S8 rather than upload.
 */
export async function isBehind(userId: string, data: LocalFinancials): Promise<boolean> {
  if (!syncAllowed(data) || isFromNewerVersion(data)) return false;
  const seen = await loadSeen(userId);
  return !seen || !sameSeen(seenOf(data), seen);
}

/**
 * "declined": the person kept their backup when asked (COPY-11), so there's nothing left to upload, but nothing was
 * backed up either (TODO 149, C). "refused": the server didn't accept this device's password, now or before.
 */
export type BackUpOutcome = "done" | "declined" | "timeout" | "failed" | "refused";

/**
 * The upload. A conflict is merged and uploaded, so the server has everything, but the merge isn't stored here: it
 * would go unsaid, as the page is leaving. This device's record is as it was, so the next sign-in's fetch merges
 * the server's copy in and says what it did (as item 8b, session 56, when an edit lands during a merge).
 */
export async function backUpForSignOut(userId: string, email: string, data: LocalFinancials): Promise<BackUpOutcome> {
  // Each refused request counts toward the account's lock (SEC-07 amended), so there's never a second.
  if (isSyncRefused(userId)) return "refused";
  try {
    const result = await pushToServer(email, data);
    if (result.ok) return "done";
    if (result.declined) return "declined";
    const merged = result.conflict ? await mergeAndPush(email, data) : null;
    if (merged?.ok) return "done";
    if (result.credentialsRefused || (merged && !merged.newerVersion && merged.credentialsRefused)) {
      markSyncRefused(userId);
      return "refused";
    }
    return result.timedOut ? "timeout" : "failed";
  } catch {
    return "failed";
  }
}
