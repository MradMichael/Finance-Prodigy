// A device's data key replaced by a new one (docs/plans/older-data-keys.md): what's needed to open an account whose key
// was replaced, or was being replaced when the app was closed. The account's row holds the new key before anything is
// locked with it, so one of the two always opens the data.
import { openWithDek, sealWithDek, fromB64, toB64, type Envelope } from "./crypto";
import type { StoredUser } from "./auth";

/** The new key, in the account's row while the replacement runs. */
export interface NextDataKey {
  id: string;
  /** The new key locked under the old one, so whatever opens the old one finds it. */
  underOld: string;
  wrappedDekPassword: Envelope;
  wrappedDekRecovery: Envelope;
  recoveryTokenEnc?: string;
}

const dataKey = (userId: string) => `essa_data_${userId}`;
/** What else an account's data key locks, apart from its data and the row's own recovery token. All of it can be made again. */
const besideTheData = (userId: string) => [`essa_seen_${userId}`, `essa_clashes_shown_${userId}`, `essa_backup_keys_${userId}`];

/** The row with the new key's locks in place of the old one's. */
function withNextKey(user: StoredUser, next: NextDataKey): StoredUser {
  const { nextDataKey: _done, recoveryTokenEnc: _old, ...rest } = user;
  return {
    ...rest, dataKeyId: next.id, wrappedDekPassword: next.wrappedDekPassword, wrappedDekRecovery: next.wrappedDekRecovery,
    ...(next.recoveryTokenEnc ? { recoveryTokenEnc: next.recoveryTokenEnc } : {}),
  };
}

/**
 * The key that opens this account's data, given the one its row's locks hold, and the row that goes with it. They differ
 * only when a replacement was cut short: after the data was written the new key is the account's, before that it never
 * was. When neither opens the data the row is left alone. Writes nothing.
 */
export async function settledKey(user: StoredUser, dek: Uint8Array): Promise<{ dek: Uint8Array; user: StoredUser }> {
  const next = user.nextDataKey;
  if (!next) return { dek, user };
  const raw = localStorage.getItem(dataKey(user.id));
  if (raw !== null) {
    const under = await openWithDek(dek, next.underOld);
    const newDek = under === null ? null : fromB64(under);
    if (newDek && (await openWithDek(newDek, raw)) !== null) return { dek: newDek, user: withNextKey(user, next) };
    if ((await openWithDek(dek, raw)) === null && isLocked(raw)) return { dek, user };
  }
  const { nextDataKey: _dropped, ...rest } = user;
  return { dek, user: rest };
}

function isLocked(raw: string): boolean {
  try { const e = JSON.parse(raw) as Partial<Envelope>; return e.v === 1 && !!e.iv && !!e.ct; } catch { return false; }
}

/** What the old key still locks beside the data, locked with the new one. What neither opens stays. */
export async function lockTheRest(userId: string, from: Uint8Array, to: Uint8Array): Promise<void> {
  if (toB64(from) === toB64(to)) return;
  for (const key of besideTheData(userId)) {
    const raw = localStorage.getItem(key);
    const plain = raw === null ? null : await openWithDek(from, raw);
    if (plain === null) continue;
    const again = await sealWithDek(to, plain);
    try { if (localStorage.getItem(key) === raw) localStorage.setItem(key, again); } catch { /* made again at the next sync */ }
  }
}
