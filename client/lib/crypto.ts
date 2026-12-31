"use client";

// AES-GCM 256-bit encryption for localStorage at-rest protection.
//
// The actual data-encryption key (DEK) is random, generated once per
// account on each device (see below for older accounts). It's
// "wrapped" (encrypted) twice — once under a key derived from the
// password, once under a key derived from a one-time recovery code —
// so either secret can unlock the same DEK. This is what makes account
// recovery possible: forgetting the password doesn't mean losing the
// key, as long as the recovery code was saved.
//
// Accounts created before this existed have no wrapped DEK yet; auth.ts
// migrates them on next sign-in by treating their original
// password-derived key as the DEK (see migrateLegacyEnvelope), and then
// replaces that key with a random one (docs/plans/older-data-keys.md).

const KEY_STORE = "essa_ek_v1";
const TOKEN_STORE = "essa_st_v1";
const ALGO = { name: "AES-GCM", length: 256 } as const;
const PBKDF2_ITERATIONS = 120_000;

/** `rounds`: how many the key that opens it took, on a password's envelope that says so. Without it, 120,000. */
export type Envelope = { v: 1; iv: string; ct: string; rounds?: number };

/** The rounds a stored password lock says it took (docs/plans/stronger-passwords.md); one that doesn't say, or can't be read, took 120,000. */
export function roundsOf(said: unknown): number {
  return typeof said === "number" && Number.isInteger(said) && said > 0 && said <= 10_000_000 ? said : PBKDF2_ITERATIONS;
}

/** The rounds a password lock is made with. A recovery code's stays at 120,000: a code is 80 random bits, past any guessing. */
export const PASSWORD_ROUNDS = 600_000;
let passwordRounds = PASSWORD_ROUNDS;
export const newLockRounds = (): number => passwordRounds;
/** Tests only (vitest.setup.ts), so suites that sign in many times stay quick. Null restores. */
export function setPasswordRoundsForTests(n: number | null): void { passwordRounds = n ?? PASSWORD_ROUNDS; }

// DI-07 (2026-10-01): never hand String.fromCharCode every
// byte in one call. Each byte becomes a separate argument, and past ~124,000
// of them the engine throws "Maximum call stack size exceeded" -- which failed
// every save once stored data passed ~124 KB (about 480 transactions). 32,768
// per call stays far under any engine's argument limit (JavaScriptCore caps
// arguments at 65,536).
const B64_CHUNK = 0x8000;

// R4 (session 51 review): apply, not a spread. A spread walks the chunk through the array iterator, which
// cost 164 ms an entry on a phone at 1,500 entries; apply reads the typed array by index. Same arguments.
// Item 5 (owner, session 57; R4's plan item 7, its first step): the browser's own base64 where it has it
// (Uint8Array.prototype.toBase64; MDN: Baseline 2025, newly available; older browsers, Samsung Internet among them,
// lack it). The same text as the loop below (the standard alphabet, with padding), checked by test and live in Edge,
// so what is stored doesn't change.
export function toB64(bytes: Uint8Array): string {
  const native = (bytes as Uint8Array & { toBase64?: () => string }).toBase64;
  if (typeof native === "function") return native.call(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += B64_CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + B64_CHUNK) as unknown as number[]);
  }
  return btoa(binary);
}
// R2 (session 51 review): an indexed loop. Uint8Array.from with a callback made one call per byte, 315-329
// ms of every app open on a phone at 1,500 entries. atob's output is one character per byte (0-255).
export function fromB64(s: string): Uint8Array {
  const binary = atob(s);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** PBKDF2 key-encryption-key (KEK) — used only to wrap/unwrap the DEK, never to encrypt data directly. */
async function deriveKek(secret: string, salt: string, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(secret), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: enc.encode(salt), iterations, hash: "SHA-256" },
    keyMaterial,
    ALGO,
    true,
    ["encrypt", "decrypt"],
  );
}

async function wrapDek(dek: Uint8Array, kek: CryptoKey): Promise<Envelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, kek, dek as BufferSource);
  return { v: 1, iv: toB64(iv), ct: toB64(new Uint8Array(buf)) };
}

/** Returns the unwrapped DEK, or null if the secret/envelope don't match (wrong code, tampered data, etc). */
async function unwrapDek(env: Envelope, kek: CryptoKey): Promise<Uint8Array | null> {
  try {
    const buf = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(env.iv) as BufferSource }, kek, fromB64(env.ct) as BufferSource);
    return new Uint8Array(buf);
  } catch {
    return null; // AES-GCM auth tag mismatch — wrong key
  }
}

/** Readable recovery code, e.g. "K7QM-4XPZ-9RTL-2WJC". Not stored anywhere raw — only wrapped-DEK envelopes derived from it. */
export function generateRecoveryCode(): string {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // no 0/O/1/I — avoids transcription mistakes
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return [0, 4, 8, 12].map((i) => chars.slice(i, i + 4).join("")).join("-");
}

/** Strips everything but letters/digits and uppercases, so "k7qm 4xpz-9rtl2wjc" and "K7QM-4XPZ-9RTL-2WJC" derive the same key — a hand-retyped code shouldn't fail just because the dashes/spacing don't match exactly. */
function canonicalizeRecoveryCode(code: string): string {
  return code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export interface DekEnvelopes {
  wrappedPassword: Envelope;
  wrappedRecovery: Envelope;
  recoveryCode: string;
}

/** New account: generates a fresh random DEK and wraps it under the password and a new recovery code. */
export async function createEnvelopes(password: string, userId: string): Promise<DekEnvelopes & { dek: Uint8Array }> {
  const dek = crypto.getRandomValues(new Uint8Array(32));
  return { dek, ...(await rewrapEnvelopes(dek, password, userId)) };
}

/**
 * Legacy account (pre-dates recovery codes): treats its existing
 * password-derived key as the DEK, so already-encrypted data keeps
 * decrypting unchanged, then wraps that same DEK under the password and
 * a new recovery code going forward.
 */
export async function migrateLegacyEnvelope(password: string, userId: string): Promise<DekEnvelopes & { dek: Uint8Array }> {
  const legacyKek = await deriveKek(password, `essa-v1-${userId}`); // same salt the old deriveKey() used
  const raw = await crypto.subtle.exportKey("raw", legacyKek);
  const dek = new Uint8Array(raw);
  return { dek, ...(await rewrapEnvelopes(dek, password, userId)) };
}

/** Session 28, item 3: the pre-envelope key a legacy account's data was encrypted with (migrateLegacyEnvelope's DEK), to open a copy kept from then. Writes nothing. */
export async function legacyKey(password: string, userId: string): Promise<Uint8Array> {
  const legacyKek = await deriveKek(password, `essa-v1-${userId}`);
  return new Uint8Array(await crypto.subtle.exportKey("raw", legacyKek));
}

/** Wraps an existing DEK under a (possibly new) password and a freshly-generated recovery code. Used for both initial creation and password-reset re-wrapping. */
export async function rewrapEnvelopes(dek: Uint8Array, password: string, userId: string): Promise<DekEnvelopes> {
  const recoveryCode = generateRecoveryCode();
  const [wrappedPassword, wrappedRecovery] = await Promise.all([rewrapPasswordOnly(dek, password, userId), wrapWithRecoveryCode(dek, recoveryCode, userId)]);
  return { wrappedPassword, wrappedRecovery, recoveryCode };
}

/**
 * Re-wraps the CURRENT session's already-unlocked DEK under a freshly
 * generated recovery code, leaving the password-wrapped side untouched.
 * For a signed-in user who wants a new recovery code (lost the old one,
 * or just wants to rotate it) without a full password-reset flow — unlike
 * rewrapEnvelopes, this never needs the plaintext password at all, which
 * matters because a normal signed-in session never has it: only the
 * unlocked DEK lives in sessionStorage after sign-in, never the password
 * itself. The old recovery code (and the wrappedDekRecovery envelope it
 * unwraps) stops working the moment this replaces it.
 */
export async function rewrapRecoveryOnly(dek: Uint8Array, userId: string): Promise<{ wrappedRecovery: Envelope; recoveryCode: string }> {
  const recoveryCode = generateRecoveryCode();
  return { wrappedRecovery: await wrapWithRecoveryCode(dek, recoveryCode, userId), recoveryCode };
}

/** Wraps a DEK under a recovery code that's in hand. */
export async function wrapWithRecoveryCode(dek: Uint8Array, recoveryCode: string, userId: string): Promise<Envelope> {
  return wrapDek(dek, await deriveKek(canonicalizeRecoveryCode(recoveryCode), `essa-recovery-v1-${userId}`));
}

/**
 * Session 27, item 1 (owner; merged in session 28): rewrapRecoveryOnly's twin. Re-wraps an
 * already-unwrapped DEK under a new password and leaves the recovery side as
 * it is: a stale device moving to the password changed on another device. The
 * DEK, so every record it encrypts, doesn't change.
 */
export async function rewrapPasswordOnly(dek: Uint8Array, password: string, userId: string): Promise<Envelope> {
  const rounds = passwordRounds;
  const kek = await deriveKek(password, `essa-kek-v1-${userId}`, rounds);
  return { ...(await wrapDek(dek, kek)), rounds };
}

/** Unwraps the DEK using the password. Returns null if the envelope doesn't match (shouldn't happen if the password was already verified against pwHash). */
export async function unwrapWithPassword(password: string, userId: string, wrapped: Envelope): Promise<Uint8Array | null> {
  const kek = await deriveKek(password, `essa-kek-v1-${userId}`, roundsOf(wrapped.rounds));
  return unwrapDek(wrapped, kek);
}

/** Unwraps the DEK using a recovery code. Returns null if the code is wrong. */
export async function unwrapWithRecoveryCode(code: string, userId: string, wrapped: Envelope): Promise<Uint8Array | null> {
  const kek = await deriveKek(canonicalizeRecoveryCode(code), `essa-recovery-v1-${userId}`);
  return unwrapDek(wrapped, kek);
}

/**
 * FB-1b (SEC-01): seals a small secret under a given data key -- the same
 * AES-GCM envelope encryptJSON writes, but with the key passed in instead of
 * read from this tab's session. signUp needs that: it holds the new account's
 * key before any session exists. Used for the recovery token, which must never
 * sit in localStorage in plain text.
 */
export async function sealWithDek(dek: Uint8Array, plaintext: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", dek as BufferSource, ALGO, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext));
  const env: Envelope = { v: 1, iv: toB64(iv), ct: toB64(new Uint8Array(buf)) };
  return JSON.stringify(env);
}

/** sealWithDek's reverse. Null when it can't be opened -- a different key or a damaged envelope -- never a throw. */
export async function openWithDek(dek: Uint8Array, sealed: string): Promise<string | null> {
  try {
    const env = JSON.parse(sealed) as Partial<Envelope>;
    if (env.v !== 1 || !env.iv || !env.ct) return null;
    const key = await crypto.subtle.importKey("raw", dek as BufferSource, ALGO, false, ["decrypt"]);
    const buf = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(env.iv) as BufferSource }, key, fromB64(env.ct) as BufferSource);
    return new TextDecoder().decode(buf);
  } catch {
    return null;
  }
}

// Which of an account's data keys this tab holds (docs/plans/older-data-keys.md): the account's row names its key
// (`dataKeyId`) once it has been replaced, so a tab still holding the one before it is as good as signed out.
const KEY_OF_STORE = "essa_ek_of_v1";

/** The id the account's row gives its data key; "" for one that was never replaced, null when the row can't be read. */
export function dataKeyIdOf(userId: string): string | null {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem("essa_users_v1") ?? "[]");
    const row = Array.isArray(rows) ? (rows as ({ id?: unknown; dataKeyId?: unknown } | null)[]).find((u) => u?.id === userId) : undefined;
    return row ? (typeof row.dataKeyId === "string" ? row.dataKeyId : "") : null;
  } catch { return null; }
}

/** False only when the row says that this tab's key has been replaced. */
function sessionKeyIsCurrent(): boolean {
  try {
    const held = JSON.parse(sessionStorage.getItem(KEY_OF_STORE) ?? "null") as { userId: string; id: string } | null;
    const userId = held?.userId ?? (JSON.parse(localStorage.getItem("essa_session_v1") ?? "null") as { userId?: string } | null)?.userId;
    if (!userId) return true;
    const now = dataKeyIdOf(userId);
    return now === null || now === (held?.id ?? "");
  } catch { return true; }
}

/**
 * Activates a DEK as this session's active encryption key. Call after unwrapping it by whichever path. `owner`: its account,
 * and the id its row gave the key when it was unwrapped.
 */
export function activateSessionKey(dek: Uint8Array, owner?: { userId: string; keyId?: string }): void {
  sessionStorage.setItem(KEY_STORE, toB64(dek));
  if (owner) sessionStorage.setItem(KEY_OF_STORE, JSON.stringify({ userId: owner.userId, id: owner.keyId ?? "" }));
  else sessionStorage.removeItem(KEY_OF_STORE);
}

/** Clears the session key — call on sign-out. */
export function clearEncryptionKey(): void {
  sessionStorage.removeItem(KEY_STORE);
  sessionStorage.removeItem(KEY_OF_STORE);
}

/**
 * True only if a DEK is actually active in this tab's sessionStorage right
 * now. The signed-in Session record lives in localStorage (persists across
 * tabs/restarts) while the DEK deliberately lives in sessionStorage (cleared
 * on browser close, scoped per-tab) — callers that only check for a Session
 * and skip this can end up "signed in" with no key, which used to make
 * encryptJSON/decryptJSON silently fail open. Check both before touching data.
 */
export function hasActiveKey(): boolean {
  try { return sessionStorage.getItem(KEY_STORE) !== null && sessionKeyIsCurrent(); }
  catch { return false; }
}

/** The current session's active DEK, if one's unlocked, for callers (like rewrapRecoveryOnly) that need the raw key rather than just a yes/no check. */
export function getActiveDek(): Uint8Array | null {
  try {
    const b64 = sessionStorage.getItem(KEY_STORE);
    return b64 && sessionKeyIsCurrent() ? fromB64(b64) : null;
  } catch { return null; }
}

/**
 * For the legacy sign-in migration only: proves a candidate password is
 * genuinely correct by actually decrypting this account's stored data with
 * the DEK it would derive, rather than trusting the legacy djb2 checksum
 * alone (32-bit and unsalted — brute-forceable in well under a minute).
 * Returns true/false when there's stored data to check against, or null
 * when there isn't yet (a legacy account that's never saved anything) —
 * callers should fall back to the checksum only in that narrow null case,
 * since there's nothing real to cryptographically verify against.
 */
export async function verifyLegacyPassword(password: string, userId: string): Promise<boolean | null> {
  let raw: string | null;
  try { raw = localStorage.getItem(`essa_data_${userId}`); } catch { return null; }
  if (!raw) return null;
  let parsed: Partial<Envelope>;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (parsed.v !== 1 || !parsed.iv || !parsed.ct) return null; // unencrypted legacy data — nothing to verify against
  const legacyKek = await deriveKek(password, `essa-v1-${userId}`);
  const result = await unwrapDek(parsed as Envelope, legacyKek);
  return result !== null;
}

/**
 * Shared PBKDF2-derive-bits-then-base64 primitive behind both sync tokens
 * below — keeps the iteration count at a single source of truth
 * (PBKDF2_ITERATIONS) instead of a copy-pasted literal per token.
 *
 * NFC-normalizes the secret first: a password/recovery code containing an
 * accented letter or a "smart quote" can be delivered as different Unicode
 * byte sequences by different keyboards for what looks like the identical
 * string (e.g. iOS vs a desktop IME), which would otherwise derive a
 * different token per device and desync sync credentials that a user
 * would swear are the same password. Deliberately NOT applied to the local
 * password-hash/DEK-wrap derivations elsewhere in this file — those
 * protect data already encrypted under the un-normalized form for
 * existing accounts, and changing that retroactively needs a real
 * migration, not a one-line tweak.
 */
async function derivePbkdf2Token(secret: string, salt: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(secret.normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: enc.encode(salt), iterations, hash: "SHA-256" },
    keyMaterial,
    256,
  );
  return toB64(new Uint8Array(bits));
}

/**
 * Derives a bearer token proving knowledge of the account password, sent
 * to the sync API instead of the password itself. Uses a different salt
 * than the password KEK (deriveKek above) so the two secrets are
 * cryptographically independent even though both come from the same
 * password.
 */
export async function deriveSyncToken(password: string, email: string): Promise<string> {
  return derivePbkdf2Token(password, `essa-sync-v1-${email.toLowerCase().trim()}`);
}

/** Call this immediately after a successful sign-in or sign-up. Returns the token (e.g. for a relink call after a password reset). */
export async function initSyncToken(password: string, email: string): Promise<string> {
  const token = await deriveSyncToken(password, email);
  sessionStorage.setItem(TOKEN_STORE, token);
  await strongTokenFor(email, token);
  return token;
}

// The strong token (docs/plans/stronger-passwords.md): the first one stretched again, so that what the server keeps costs
// a guesser 600,000 rounds a password. Made from the first token, not the password, so a device that's already signed
// in, or was opened with a fingerprint, needs nothing typed.
const STRONG_STORE = "essa_st_strong_v1";
export const STRONG_TOKEN_ROUNDS = 480_000;
let strongRounds = STRONG_TOKEN_ROUNDS;
/** Tests only (vitest.setup.ts), so suites that sign in many times stay quick. Null restores. */
export function setStrongTokenRoundsForTests(n: number | null): void { strongRounds = n ?? STRONG_TOKEN_ROUNDS; }
const strongTag = (email: string, token: string) => `${email.toLowerCase().trim()}|${token}|`;

/** The strong token if this tab has already made it, without waiting: for the upload sent as the page goes away. */
export function strongTokenNow(email: string, token: string): string | null {
  try {
    const kept = sessionStorage.getItem(STRONG_STORE);
    const tag = strongTag(email, token);
    return kept?.startsWith(tag) ? kept.slice(tag.length) : null;
  } catch { return null; }
}

/** The strong token for this first one. Kept for the tab when it's the session's own. */
export async function strongTokenFor(email: string, token: string): Promise<string> {
  const ready = strongTokenNow(email, token);
  if (ready) return ready;
  const strong = await derivePbkdf2Token(token, `essa-sync-v2-${email.toLowerCase().trim()}`, strongRounds);
  try {
    if (getSyncToken() === token) sessionStorage.setItem(STRONG_STORE, strongTag(email, token) + strong);
  } catch { /* made again next time */ }
  return strong;
}

/**
 * Derives a second, independent proof-of-ownership token from the account's
 * recovery code, registered on the server alongside the password-derived
 * sync token (see /api/sync/relink). A password reset changes the sync
 * token but not this one's underlying secret in the way that matters: the
 * OLD recovery code is exactly what recoverAccount() already requires the
 * user to type in, so it can authorize swapping in the new sync token
 * without ever sending the password or recovery code itself to the server.
 */
export async function deriveRecoveryToken(recoveryCode: string, email: string): Promise<string> {
  return derivePbkdf2Token(canonicalizeRecoveryCode(recoveryCode), `essa-sync-recovery-v1-${email.toLowerCase().trim()}`);
}

/** App plan item 3: puts back a backup token saved behind the phone's biometric lock (lib/deviceUnlock.ts). */
export function restoreSyncToken(token: string): void {
  sessionStorage.setItem(TOKEN_STORE, token);
}

/** Clears the session token — call on sign-out. */
export function clearSyncToken(): void {
  sessionStorage.removeItem(TOKEN_STORE);
  sessionStorage.removeItem(STRONG_STORE);
}

/** Returns the cached sync token, or null if the user hasn't signed in this session. */
export function getSyncToken(): string | null {
  try { return sessionStorage.getItem(TOKEN_STORE); } catch { return null; }
}

async function getKey(): Promise<CryptoKey | null> {
  try {
    const b64 = sessionStorage.getItem(KEY_STORE);
    if (!b64 || !sessionKeyIsCurrent()) return null;
    const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return crypto.subtle.importKey("raw", raw, ALGO, false, ["encrypt", "decrypt"]);
  } catch {
    return null;
  }
}

/**
 * Encrypts a JSON string. Returns the envelope JSON string.
 * Throws if there's no active key rather than silently storing plaintext —
 * a missing key here means the caller skipped the hasActiveKey() check
 * (e.g. a stale session outliving its per-tab key) and is about to persist
 * data it can't actually protect. Callers should guard with hasActiveKey()
 * before ever reaching this point; this throw is the backstop.
 */
export async function encryptJSON(plaintext: string): Promise<string> {
  const key = await getKey();
  if (!key) throw new Error("ENCRYPTION_KEY_MISSING");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  const env: Envelope = { v: 1, iv: toB64(iv), ct: toB64(new Uint8Array(buf)) };
  return JSON.stringify(env);
}

/**
 * Decrypts an envelope JSON string. Falls back to returning the input
 * unchanged only when it's genuinely plain JSON (migration from unencrypted
 * storage) — that's the one legitimate fallback. If it IS an encrypted
 * envelope but there's no key, or the key doesn't actually decrypt it, this
 * throws instead of returning the raw envelope/garbage as if it were real
 * data: silently succeeding here used to make a stale session look like an
 * empty account, and a subsequent save would then overwrite the real
 * encrypted record with that empty state.
 */
export async function decryptJSON(input: string): Promise<string> {
  let parsed: Partial<Envelope>;
  try {
    parsed = JSON.parse(input);
  } catch {
    return input; // not valid JSON at all — let the caller's own parse surface the real problem
  }
  if (parsed.v !== 1 || !parsed.iv || !parsed.ct) return input; // plain JSON — legit unencrypted-migration case

  const key = await getKey();
  if (!key) throw new Error("ENCRYPTION_KEY_MISSING");

  try {
    const iv = fromB64(parsed.iv) as BufferSource;
    const ct = fromB64(parsed.ct) as BufferSource;
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error("DECRYPT_FAILED");
  }
}
