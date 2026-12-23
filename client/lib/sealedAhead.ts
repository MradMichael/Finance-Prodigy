// Encrypted server backup (owner, 23 Dec 2026: "Build it"; docs/plans/encrypted-backup.md). The upload sent as the
// page goes away can't wait for encryption, so Home seals each change's copy as it schedules the ordinary upload, and
// that upload (pushToServer's `leaving`) carries the copy sealed here. Its own module, so Home's import of it is real
// wherever a test replaces the sync module.
import { getSession } from "./auth";
import { getActiveDek } from "./crypto";
import { backupKeyForUpload, sealCopy, type SealedCopy } from "./backupKey";
import type { LocalFinancials } from "./localData";

const sealedAhead = new WeakMap<LocalFinancials, SealedCopy>();

/** The signed-in account behind an upload or a download, with its data key, when this tab has both. */
export function keysHere(email: string): { userId: string; dek: Uint8Array } | null {
  const s = getSession();
  const userId = s && s.email.toLowerCase() === email.toLowerCase().trim() ? s.userId : null;
  const dek = getActiveDek();
  return userId && dek ? { userId, dek } : null;
}

/** Seals a copy now, for the upload sent if the page goes away. Nothing when this device has no backup key yet. */
export async function sealAheadForServer(email: string, data: LocalFinancials): Promise<void> {
  try {
    const here = keysHere(email);
    if (!here) return;
    const k = await backupKeyForUpload(here.userId, here.dek);
    if (k) sealedAhead.set(data, await sealCopy(data, k.bk, k.wraps));
  } catch { /* the ordinary upload seals it */ }
}

/** The copy sealed ahead for this data, if any. */
export function sealedAheadFor(data: LocalFinancials): SealedCopy | undefined {
  return sealedAhead.get(data);
}
