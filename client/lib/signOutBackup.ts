// TODO 142 (AUDIT 2.4.190; plan B, owner-approved 2026-11-29/30): what a sign-out asks before it goes, and the upload it
// makes. Signing out never clears the account's data on this device; what it would drop is the upload, until this device
// signs in again. The flow is components/useSignOut.tsx.
import { syncAllowed, isFromNewerVersion, type LocalFinancials } from "./localData";
import { pushToServer, mergeAndPush } from "./syncService";
import { loadSeen, seenOf, sameSeen } from "./syncSeen";
import { isSyncRefused, markSyncRefused } from "./syncRefused";

/** The owner's words, B-S1 to B-S6 (2026-11-29). */
export const SIGN_OUT = {
  backingUp: "Backing up your last changes before you sign out.",
  signOutNow: "Sign out now",
  failed: "Your last changes couldn't be backed up. They stay only on this device until you sign in here again.",
  tryAgain: "Try again",
  stay: "Stay signed in",
  ifNow: "If you sign out now, your last changes stay only on this device until you sign in here again.",
} as const;

/**
 * Whether this copy holds something this device's last backup doesn't. Never with backup off, undecided, or
 * stopped here (refused credentials, or a copy from newer code): there's no upload to wait for.
 */
export async function isBehind(userId: string, data: LocalFinancials): Promise<boolean> {
  if (!syncAllowed(data) || isFromNewerVersion(data) || isSyncRefused(userId)) return false;
  const seen = await loadSeen(userId);
  return !seen || !sameSeen(seenOf(data), seen);
}

export type BackUpOutcome = "done" | "timeout" | "failed";

/**
 * The upload. A conflict is merged and uploaded, so the server has everything, but the merge isn't stored here: it
 * would go unsaid, as the page is leaving. This device's record is as it was, so the next sign-in's fetch merges
 * the server's copy in and says what it did (as item 8b, session 56, when an edit lands during a merge).
 */
export async function backUpForSignOut(userId: string, email: string, data: LocalFinancials): Promise<BackUpOutcome> {
  // Each refused request counts toward the account's lock (SEC-07 amended), so there's never a second.
  if (isSyncRefused(userId)) return "failed";
  try {
    const result = await pushToServer(email, data);
    if (result.ok || result.declined) return "done"; // declined: COPY-11, the person kept their backup when asked
    const merged = result.conflict ? await mergeAndPush(email, data) : null;
    if (merged?.ok) return "done";
    if (result.credentialsRefused || (merged && !merged.newerVersion && merged.credentialsRefused)) markSyncRefused(userId);
    return result.timedOut ? "timeout" : "failed";
  } catch {
    return "failed";
  }
}
