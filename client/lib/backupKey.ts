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
 * password reset, a new recovery code). When the device already holds the backup key and the secret is a new one, its
 * wrap is made again, for a first upload. An encrypted copy already on the server gets its new wraps with the new
 * credentials (rewrapSealedCopy), and adoptBackupKey then keeps those.
 */
export async function storeBackupSecrets(
  userId: string, dek: Uint8Array, email: string, s: { password?: string; recoveryCode?: string },
): Promise<void> {
  const kept = await readKept(userId, dek);
  const bk = kept.bk ? fromB64(kept.bk) : null;
  if (s.password) {
    const pw = await deriveWrapKey("password", s.password, email);
    const same = kept.pw === toB64(pw);
    kept.pw = toB64(pw);
    if (bk && kept.wraps && !same) kept.wraps = { ...kept.wraps, password: await wrapBackupKey(bk, pw) };
  }
  if (s.recoveryCode) {
    const rc = await deriveWrapKey("recovery", s.recoveryCode, email);
    const same = kept.rc === toB64(rc);
    kept.rc = toB64(rc);
    if (bk && kept.wraps && !same) kept.wraps = { ...kept.wraps, recovery: await wrapBackupKey(bk, rc) };
  }
  await writeKept(userId, dek, kept);
}

/**
 * Keeps the backup key of the server's copy, with that copy's wraps exactly as they are: the server takes an upload
 * only with them (docs/plans/sealed-backup-keys.md). A password or a recovery code kept here that no longer opens them
 * is out of date (another device changed it), so it's dropped.
 */
export async function adoptBackupKey(userId: string, dek: Uint8Array, bk: Uint8Array, wraps: BackupWraps): Promise<void> {
  const kept = await readKept(userId, dek);
  const opens = async (key: string | undefined, env: Envelope | undefined) => !!key && !!env && (await unwrapBackupKey(env, fromB64(key))) !== null;
  await writeKept(userId, dek, {
    ...((await opens(kept.pw, wraps.password)) ? { pw: kept.pw } : {}),
    ...((await opens(kept.rc, wraps.recovery)) ? { rc: kept.rc } : {}),
    bk: toB64(bk), wraps,
  });
}

/**
 * The server has a newer recovery code than this device's (its readable copy can't be encrypted under the old one):
 * the code and what was made with it are dropped, so this device uploads as before.
 */
export async function dropOutdatedCode(userId: string, dek: Uint8Array): Promise<void> {
  const kept = await readKept(userId, dek);
  await writeKept(userId, dek, kept.pw ? { pw: kept.pw } : {});
}

/**
 * The key and wraps an upload seals with. Made here on first use, when the device holds the wrap keys of both the
 * password and the recovery code. A copy is never sealed without a recovery wrap, so a forgotten password can always
 * still open it. Null otherwise (a device signed in before this change, or an account whose recovery code this device
 * never saw): that upload goes as before, and the server refuses it over a copy that is already sealed. `hasCode`: this
 * device's own recovery code is the one that opens the copy.
 */
export async function backupKeyForUpload(userId: string, dek: Uint8Array): Promise<{ bk: Uint8Array; wraps: BackupWraps; hasCode: boolean } | null> {
  const kept = await readKept(userId, dek);
  if (kept.bk && kept.wraps) return kept.wraps.recovery ? { bk: fromB64(kept.bk), wraps: kept.wraps, hasCode: !!kept.rc } : null;
  if (!kept.pw || !kept.rc) return null;
  const bk = newBackupKey();
  const wraps: BackupWraps = { password: await wrapBackupKey(bk, fromB64(kept.pw)), recovery: await wrapBackupKey(bk, fromB64(kept.rc)) };
  await writeKept(userId, dek, { ...kept, bk: toB64(bk), wraps });
  return { bk, wraps, hasCode: true };
}

/** Whether backupKeyForUpload would give a key, without making one: what this device sends next is encrypted, or readable. */
export async function canSealUpload(userId: string, dek: Uint8Array): Promise<boolean> {
  const kept = await readKept(userId, dek);
  return kept.bk && kept.wraps ? !!kept.wraps.recovery : !!kept.pw && !!kept.rc;
}

/** A secret typed for this one read (sign-in on a new device, recovery), before the account exists here. */
export type BackupUnlock = { password: string } | { recoveryCode: string };

export type OpenedCopy = { data: LocalFinancials; bk: Uint8Array; wraps: BackupWraps };

/** The same locks on the same key: what this device keeps is this very copy's. */
const sameLocks = (a: BackupWraps | undefined, b: BackupWraps): boolean =>
  !!a && a.password.ct === b.password.ct && a.password.iv === b.password.iv && a.recovery?.ct === b.recovery?.ct && a.recovery?.iv === b.recovery?.iv;

/**
 * The backup keys that may open a sealed copy, made one at a time as each is asked for: the key this device holds, then
 * what the copy's own wraps give for the secret typed now or the wrap keys this device holds. `own`: certainly this copy's.
 */
async function keysToTry(
  sealed: SealedCopy, email: string, here: { userId: string; dek: Uint8Array } | null, unlock?: BackupUnlock,
): Promise<(() => Promise<{ bk: Uint8Array; own: boolean } | null>)[]> {
  const kept = here ? await readKept(here.userId, here.dek) : {};
  const out: (() => Promise<{ bk: Uint8Array; own: boolean } | null>)[] = [];
  if (kept.bk) out.push(async () => ({ bk: fromB64(kept.bk!), own: sameLocks(kept.wraps, sealed.wraps) }));
  const unwrapped = (kind: BackupKeyKind, key: () => Promise<Uint8Array>) => out.push(async () => {
    const env = kind === "password" ? sealed.wraps.password : sealed.wraps.recovery;
    const bk = env ? await unwrapBackupKey(env, await key()) : null;
    return bk && { bk, own: true };
  });
  if (unlock && "password" in unlock) unwrapped("password", () => deriveWrapKey("password", unlock.password, email));
  if (unlock && "recoveryCode" in unlock) unwrapped("recovery", () => deriveWrapKey("recovery", unlock.recoveryCode, email));
  if (kept.pw) unwrapped("password", async () => fromB64(kept.pw!));
  if (kept.rc) unwrapped("recovery", async () => fromB64(kept.rc!));
  return out;
}

/**
 * Opens a sealed copy: with the key this device holds, else by unwrapping the copy's own wraps with the secret typed
 * now or the wrap keys this device holds. Null when nothing here opens it.
 */
export async function openSealedCopy(
  sealed: SealedCopy, email: string, here: { userId: string; dek: Uint8Array } | null, unlock?: BackupUnlock,
): Promise<OpenedCopy | null> {
  for (const next of await keysToTry(sealed, email, here, unlock)) {
    const key = await next();
    const data = key && await openCopy(sealed, key.bk);
    if (data) return { data, bk: key.bk, wraps: sealed.wraps };
  }
  return null;
}

/**
 * Asked once openSealedCopy has found nothing that opens the copy: whether that's the copy's fault. True when a key that is
 * certainly this copy's doesn't open its data; false when nothing here proves it, a wrong password included
 * (docs/plans/damaged-backup-words.md).
 */
export async function sealedCopyDamaged(
  sealed: SealedCopy, email: string, here: { userId: string; dek: Uint8Array } | null, unlock?: BackupUnlock,
): Promise<boolean> {
  for (const next of await keysToTry(sealed, email, here, unlock)) {
    const key = await next();
    if (key?.own && !(await openCopy(sealed, key.bk))) return true;
  }
  return false;
}

/** Marked as a sealed copy but missing one of its parts: damaged, not a copy from newer code. */
export function isBrokenSealedCopy(x: unknown): boolean {
  return !!x && typeof x === "object" && (x as Partial<SealedCopy>).format === SEALED_FORMAT && !isSealedCopy(x);
}

/**
 * The wraps for new credentials: the copy's own backup key, wrapped again under the new password, the new recovery
 * code, or both; the other wrap stays as it is. Null when nothing here opens the copy, so nothing may be changed.
 */
export async function rewrapSealedCopy(
  sealed: SealedCopy, email: string, here: { userId: string; dek: Uint8Array } | null,
  next: { password?: string; recoveryCode?: string }, unlock?: BackupUnlock,
): Promise<{ bk: Uint8Array; wraps: BackupWraps } | null> {
  const opened = await openSealedCopy(sealed, email, here, unlock);
  if (!opened) return null;
  const wraps: BackupWraps = { ...sealed.wraps };
  if (next.password) wraps.password = await wrapBackupKey(opened.bk, await deriveWrapKey("password", next.password, email));
  if (next.recoveryCode) wraps.recovery = await wrapBackupKey(opened.bk, await deriveWrapKey("recovery", next.recoveryCode, email));
  return { bk: opened.bk, wraps };
}
