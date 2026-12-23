"use client";

// Encrypted server backup (owner, 23 Dec 2026: "Build it"; plan docs/plans/encrypted-backup.md).
//
// The copy on the server is encrypted on the device with one BACKUP KEY per account, shared by every device of
// that account. The key travels with the copy, wrapped twice: under a key made from the password, and under one
// made from the recovery code registered on the server. The server stores only ciphertext and the two wrapped
// keys, and can open neither: the sync token and the recovery token it sees are made with other salts.
//
// A device keeps, sealed under its own data key (DEK) in its own storage: the backup key and its wraps once it has
// them, and the two wrap keys (made at sign-in, account creation or recovery, while the password or the code is in
// hand), so it can open and seal copies later without asking for either again.
import { toB64, fromB64, sealWithDek, openWithDek, type Envelope } from "./crypto";
import type { LocalFinancials } from "./localData";

/** The sealed copy's mark. */
export const SEALED_FORMAT = "essa-sealed-v2";
/**
 * Added to the data's schemaVersion on the outside of a sealed copy. The server compares that number to refuse a
 * push from older code (server/src/lib/clientVersion.ts), and an older device reads it as a copy from newer code
 * (isFromNewerVersion) and stops syncing with "Reload ESSA to update it", so it never mistakes ciphertext for data.
 */
export const SEALED_SCHEMA_OFFSET = 1000;
/** PBKDF2-SHA256 rounds for the two wrap keys (OWASP's figure for PBKDF2-SHA256). */
export const BACKUP_KDF_ITERATIONS = 600_000;
let kdfIterations = BACKUP_KDF_ITERATIONS;
/** Tests only (vitest.setup.ts): fewer rounds, so suites that sign in many times stay quick. Null restores. */
export function setBackupKdfIterationsForTests(n: number | null): void { kdfIterations = n ?? BACKUP_KDF_ITERATIONS; }

export type BackupWraps = { password: Envelope; recovery?: Envelope };
export interface SealedCopy {
  format: typeof SEALED_FORMAT;
  /** The data's own schemaVersion plus SEALED_SCHEMA_OFFSET. */
  schemaVersion: number;
  iv: string;
  ct: string;
  wraps: BackupWraps;
}
export type BackupKeyKind = "password" | "recovery";

const isEnvelope = (e: unknown): e is Envelope =>
  !!e && typeof e === "object" && (e as Envelope).v === 1 && typeof (e as Envelope).iv === "string" && typeof (e as Envelope).ct === "string";

export function isSealedCopy(x: unknown): x is SealedCopy {
  if (!x || typeof x !== "object") return false;
  const s = x as Partial<SealedCopy>;
  return s.format === SEALED_FORMAT && typeof s.schemaVersion === "number" && typeof s.iv === "string" && typeof s.ct === "string"
    && !!s.wraps && isEnvelope(s.wraps.password) && (s.wraps.recovery === undefined || isEnvelope(s.wraps.recovery));
}

/** The secret as it's typed: a password exactly (NFC); a recovery code without its dashes or spaces, in capitals. */
function canonical(kind: BackupKeyKind, secret: string): string {
  return kind === "recovery" ? secret.replace(/[^A-Za-z0-9]/g, "").toUpperCase() : secret.normalize("NFC");
}

/** A wrap key (32 bytes) from the password or the recovery code and the account's email. */
export async function deriveWrapKey(kind: BackupKeyKind, secret: string, email: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey("raw", enc.encode(canonical(kind, secret)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: enc.encode(`essa-backup-v2|${kind}|${email.toLowerCase().trim()}`), iterations: kdfIterations, hash: "SHA-256" },
    material, 256,
  );
  return new Uint8Array(bits);
}

async function encryptBytes(keyRaw: Uint8Array, plain: Uint8Array): Promise<Envelope> {
  const key = await crypto.subtle.importKey("raw", keyRaw as BufferSource, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain as BufferSource);
  return { v: 1, iv: toB64(iv), ct: toB64(new Uint8Array(buf)) };
}

/** Null for a wrong key or a damaged envelope, never a throw. */
async function decryptBytes(keyRaw: Uint8Array, env: Envelope): Promise<Uint8Array | null> {
  try {
    const key = await crypto.subtle.importKey("raw", keyRaw as BufferSource, "AES-GCM", false, ["decrypt"]);
    const buf = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(env.iv) as BufferSource }, key, fromB64(env.ct) as BufferSource);
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

export function newBackupKey(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}
export const wrapBackupKey = (bk: Uint8Array, wrapKey: Uint8Array): Promise<Envelope> => encryptBytes(wrapKey, bk);
export async function unwrapBackupKey(env: Envelope, wrapKey: Uint8Array): Promise<Uint8Array | null> {
  const bk = await decryptBytes(wrapKey, env);
  return bk && bk.length === 32 ? bk : null;
}

/** The copy as the server stores it: nothing of the data readable. */
export async function sealCopy(data: LocalFinancials, bk: Uint8Array, wraps: BackupWraps): Promise<SealedCopy> {
  const env = await encryptBytes(bk, new TextEncoder().encode(JSON.stringify(data)));
  const version = typeof data.schemaVersion === "number" ? data.schemaVersion : 0;
  return { format: SEALED_FORMAT, schemaVersion: version + SEALED_SCHEMA_OFFSET, iv: env.iv, ct: env.ct, wraps };
}

/** The data inside a sealed copy, or null when this key doesn't open it. */
export async function openCopy(sealed: SealedCopy, bk: Uint8Array): Promise<LocalFinancials | null> {
  const plain = await decryptBytes(bk, { v: 1, iv: sealed.iv, ct: sealed.ct });
  if (!plain) return null;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(plain));
    return parsed && typeof parsed === "object" ? (parsed as LocalFinancials) : null;
  } catch {
    return null;
  }
}

// ── On this device, sealed under the account's data key ─────────────────────────────────────────────

/** What a device keeps for one account (base64 for the keys). */
interface Kept { pw?: string; rc?: string; bk?: string; wraps?: BackupWraps }

export const backupKeysStorageKey = (userId: string) => `essa_backup_keys_${userId}`;

/** True when this device keeps anything for the account: a sync read, for the upload sent as the page goes away. */
export function keepsBackupKeys(userId: string): boolean {
  try { return localStorage.getItem(backupKeysStorageKey(userId)) !== null; } catch { return false; }
}

async function readKept(userId: string, dek: Uint8Array): Promise<Kept> {
  let raw: string | null = null;
  try { raw = localStorage.getItem(backupKeysStorageKey(userId)); } catch { return {}; }
  if (!raw) return {};
  const plain = await openWithDek(dek, raw);
  if (!plain) return {};
  try { return JSON.parse(plain) as Kept; } catch { return {}; }
}

async function writeKept(userId: string, dek: Uint8Array, kept: Kept): Promise<void> {
  localStorage.setItem(backupKeysStorageKey(userId), await sealWithDek(dek, JSON.stringify(kept)));
}

/** Removed with the account (Delete account). */
export function forgetBackupKeys(userId: string): void {
  try { localStorage.removeItem(backupKeysStorageKey(userId)); } catch { /* nothing kept */ }
}

/**
 * Keeps the wrap keys made from a password or a recovery code just typed or made (sign-in, account creation, a
 * password reset, a new recovery code). When the device already holds the backup key, the matching wrap is made again
 * under the new secret, so the next upload carries it.
 */
export async function storeBackupSecrets(
  userId: string, dek: Uint8Array, email: string, s: { password?: string; recoveryCode?: string },
): Promise<void> {
  const kept = await readKept(userId, dek);
  const bk = kept.bk ? fromB64(kept.bk) : null;
  if (s.password) {
    const pw = await deriveWrapKey("password", s.password, email);
    kept.pw = toB64(pw);
    if (bk && kept.wraps) kept.wraps = { ...kept.wraps, password: await wrapBackupKey(bk, pw) };
  }
  if (s.recoveryCode) {
    const rc = await deriveWrapKey("recovery", s.recoveryCode, email);
    kept.rc = toB64(rc);
    if (bk && kept.wraps) kept.wraps = { ...kept.wraps, recovery: await wrapBackupKey(bk, rc) };
  }
  await writeKept(userId, dek, kept);
}

/**
 * Keeps a backup key and its wraps (one opened from a server copy, or made here). Each wrap this device can make
 * itself is made again from its own wrap keys, so a recovery code made here and not yet uploaded isn't replaced by the
 * copy's older one; a wrap it can't make is taken from the copy.
 */
export async function adoptBackupKey(userId: string, dek: Uint8Array, bk: Uint8Array, wraps: BackupWraps): Promise<void> {
  const kept = await readKept(userId, dek);
  const next: BackupWraps = { ...wraps };
  if (kept.pw) next.password = await wrapBackupKey(bk, fromB64(kept.pw));
  if (kept.rc) next.recovery = await wrapBackupKey(bk, fromB64(kept.rc));
  await writeKept(userId, dek, { ...kept, bk: toB64(bk), wraps: next });
}

/**
 * The key and wraps an upload seals with. Made here on first use, when the device holds the wrap keys of both the
 * password and the recovery code. A copy is never sealed without a recovery wrap, so a forgotten password can always
 * still open it. Null otherwise (a device signed in before this change, or an account whose recovery code this device
 * never saw): that upload goes as before, and the server refuses it over a copy that is already sealed.
 */
export async function backupKeyForUpload(userId: string, dek: Uint8Array): Promise<{ bk: Uint8Array; wraps: BackupWraps } | null> {
  const kept = await readKept(userId, dek);
  if (kept.bk && kept.wraps) return kept.wraps.recovery ? { bk: fromB64(kept.bk), wraps: kept.wraps } : null;
  if (!kept.pw || !kept.rc) return null;
  const bk = newBackupKey();
  const wraps: BackupWraps = { password: await wrapBackupKey(bk, fromB64(kept.pw)), recovery: await wrapBackupKey(bk, fromB64(kept.rc)) };
  await writeKept(userId, dek, { ...kept, bk: toB64(bk), wraps });
  return { bk, wraps };
}

/** A secret typed for this one read (sign-in on a new device, recovery), before the account exists here. */
export type BackupUnlock = { password: string } | { recoveryCode: string };

export type OpenedCopy = { data: LocalFinancials; bk: Uint8Array; wraps: BackupWraps };

/**
 * Opens a sealed copy: with the key this device holds, else by unwrapping the copy's own wraps with the secret typed
 * now or the wrap keys this device holds. Null when nothing here opens it.
 */
export async function openSealedCopy(
  sealed: SealedCopy, email: string, here: { userId: string; dek: Uint8Array } | null, unlock?: BackupUnlock,
): Promise<OpenedCopy | null> {
  const kept = here ? await readKept(here.userId, here.dek) : {};
  if (kept.bk) {
    const bk = fromB64(kept.bk);
    const data = await openCopy(sealed, bk);
    if (data) return { data, bk, wraps: sealed.wraps };
  }
  const tries: [BackupKeyKind, () => Promise<Uint8Array>][] = [];
  if (unlock && "password" in unlock) tries.push(["password", () => deriveWrapKey("password", unlock.password, email)]);
  if (unlock && "recoveryCode" in unlock) tries.push(["recovery", () => deriveWrapKey("recovery", unlock.recoveryCode, email)]);
  if (kept.pw) tries.push(["password", async () => fromB64(kept.pw!)]);
  if (kept.rc) tries.push(["recovery", async () => fromB64(kept.rc!)]);
  for (const [kind, key] of tries) {
    const env = kind === "password" ? sealed.wraps.password : sealed.wraps.recovery;
    if (!env) continue;
    const bk = await unwrapBackupKey(env, await key());
    if (!bk) continue;
    const data = await openCopy(sealed, bk);
    if (data) return { data, bk, wraps: sealed.wraps };
  }
  return null;
}
