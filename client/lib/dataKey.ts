// A device's data key replaced by a new one (docs/plans/older-data-keys.md), and what's needed to open an account whose key
// was being replaced when the app was closed. The account's row holds the new key before anything is locked with it, so
// one of the two always opens the data. auth.ts's replaceDataKey puts these steps in order.
import { openWithDek, sealWithDek, fromB64, toB64, createEnvelopes, unwrapWithPassword, unwrapWithRecoveryCode, wrapWithRecoveryCode, deriveRecoveryToken, type Envelope } from "./crypto";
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
export function withNextKey(user: StoredUser, next: NextDataKey): StoredUser {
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

/**
 * Accounts made from this day on have a random data key. Recovery codes, and the random key with them, came on 4 July 2026;
 * the week after it is for apps that updated late.
 */
const RANDOM_KEYS_SINCE = Date.parse("2026-07-11T00:00:00Z");

/** Whether this account's data key may be the one made from its password: made before random keys, and not replaced since. */
export function keyMayBeFromPassword(user: Pick<StoredUser, "createdAt" | "dataKeyId">): boolean {
  return !user.dataKeyId && !(Date.parse(user.createdAt) >= RANDOM_KEYS_SINCE);
}

/**
 * A new random key and its entry for the account's row, each lock opened again and compared. `recoveryCode`: the code that
 * will open it, just made; null when the account's code isn't this device's to lock with, and the lock is then one nobody
 * holds, as on a device that joined by signing in. Null when anything doesn't match.
 */
export async function newDataKey(user: StoredUser, dek: Uint8Array, password: string, recoveryCode: string | null): Promise<{ dek: Uint8Array; next: NextDataKey } | null> {
  const made = await createEnvelopes(password, user.id);
  const wrappedDekRecovery = recoveryCode ? await wrapWithRecoveryCode(made.dek, recoveryCode, user.id) : made.wrappedRecovery;
  const token = recoveryCode ? await deriveRecoveryToken(recoveryCode, user.email) : user.recoveryTokenEnc ? await openWithDek(dek, user.recoveryTokenEnc) : null;
  const next: NextDataKey = {
    id: crypto.randomUUID(), underOld: await sealWithDek(dek, toB64(made.dek)), wrappedDekPassword: made.wrappedPassword, wrappedDekRecovery,
    ...(token ? { recoveryTokenEnc: await sealWithDek(made.dek, token) } : {}),
  };
  const same = (k: Uint8Array | null) => k !== null && toB64(k) === toB64(made.dek);
  const opens = same(await unwrapWithPassword(password, user.id, next.wrappedDekPassword)) && (!recoveryCode || same(await unwrapWithRecoveryCode(recoveryCode, user.id, wrappedDekRecovery)));
  return opens ? { dek: made.dek, next } : null;
}

export interface Relocked { key: string; from: string; to: string }

/** Everything the old key locks, locked with the new one in memory, the data first. Null when the data doesn't open, or doesn't open again. */
export async function relockItems(userId: string, from: Uint8Array, to: Uint8Array): Promise<Relocked[] | null> {
  const out: Relocked[] = [];
  for (const key of [dataKey(userId), ...besideTheData(userId)]) {
    const raw = localStorage.getItem(key);
    if (raw === null) continue;
    const isData = key === dataKey(userId);
    const plain = isData && !isLocked(raw) ? raw : await openWithDek(from, raw);
    if (plain === null) { if (isData) return null; continue; }
    const again = await sealWithDek(to, plain);
    if ((await openWithDek(to, again)) !== plain) return null;
    out.push({ key, from: raw, to: again });
  }
  return out;
}

/**
 * Writes them, with nothing awaited, while they're all still what was read; false, with nothing written, when they aren't.
 * Throws, with nothing written, when storage refuses the data. What comes after the data can be made again, so a refusal
 * there doesn't stop it.
 */
export function putRelocked(items: Relocked[], userId: string): boolean {
  if (items.some((i) => localStorage.getItem(i.key) !== i.from)) return false;
  for (const i of items) {
    try { localStorage.setItem(i.key, i.to); } catch (err) { if (i.key === dataKey(userId)) throw err; }
  }
  return true;
}

/** Kept copies the old key locks and that have no locks of their own get the old ones beside them, so the password they were locked with still opens them. */
export async function giveKeptCopiesTheirLocks(user: StoredUser, dek: Uint8Array, copies: string[]): Promise<void> {
  for (const key of copies) {
    const raw = localStorage.getItem(key);
    if (raw === null || localStorage.getItem(`${key}_envelopes`) !== null || (await openWithDek(dek, raw)) === null) continue;
    localStorage.setItem(`${key}_envelopes`, JSON.stringify({ wrappedDekPassword: user.wrappedDekPassword, wrappedDekRecovery: user.wrappedDekRecovery }));
  }
}

/**
 * What this device's account still needs (Profile's button and Home's note): its key replaced ("key"), or a new recovery
 * code, because the one that came with the replacement was never confirmed as saved ("code").
 */
export function strongerKeyNeed(userId: string): "key" | "code" | null {
  try {
    const row = (JSON.parse(localStorage.getItem("essa_users_v1") ?? "[]") as (StoredUser | null)[]).find((u) => u?.id === userId);
    if (!row?.wrappedDekPassword) return null;
    return keyMayBeFromPassword(row) ? "key" : row.codeToSave ? "code" : null;
  } catch { return null; }
}
