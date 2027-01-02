"use client";

import { clearSyncRefused, isSyncRefused, clearBackupSealedStop, markPasswordChangedHere, stopMayBeFromOldTab, forgetPasswordChangedHere } from "./syncRefused";
import { storeBackupSecrets, adoptBackupKey, forgetBackupKeys, rewrapSealedCopy, sealedCopyDamaged, type BackupUnlock, type BackupWraps, type SealedCopy } from "./backupKey";
import { appStorageSettled } from "./appStorage";
import { clearSharedFiles } from "./phoneShare";
import { forgetDeviceUnlockFor } from "./deviceUnlock";
import { clearPhoneReminders } from "./phoneReminders";
import { settledKey, lockTheRest, withNextKey, newDataKey, relockItems, putRelocked, giveKeptCopiesTheirLocks, keyMayBeFromPassword } from "./dataKey";
import { toB64 as b64, fromB64 as unb64, hasActiveKey, clearEncryptionKey, clearSyncToken, getActiveDek, sealWithDek, openWithDek, activateSessionKey, restoreSyncToken, dataKeyIdOf, roundsOf, newLockRounds, rewrapPasswordOnly, unwrapWithPassword, deriveSyncToken, strongTokenFor } from "./crypto";
import { later, said, t } from "./words";

// ─────────────────────────────────────────────────────────────────────────────
// ESSA — local auth layer (localStorage, no backend required)
// Each user's financial data is namespaced under their unique ID so records
// are completely isolated. Swap the localStorage calls for API calls once
// a real database + JWT backend is wired up.
// ─────────────────────────────────────────────────────────────────────────────

const USERS_KEY   = "essa_users_v1";
const SESSION_KEY = "essa_session_v1";

export interface StoredUser {
  id:        string;
  email:     string;
  name:      string;
  pwHash:    string;
  createdAt: string;
  isAdmin?:  boolean;
  /** Data-encryption key wrapped under the password / a recovery code. Absent on accounts created before recovery codes existed — migrated on next sign-in. */
  wrappedDekPassword?: import("./crypto").Envelope;
  wrappedDekRecovery?: import("./crypto").Envelope;
  /**
   * The token derived from the current recovery code (deriveRecoveryToken),
   * ENCRYPTED under this account's data key (sealWithDek). SEC-01 / FB-1b:
   * this is not a verifier like pwHash -- it's the exact secret the server
   * checks at /relink, so whoever reads it can relink the account to tokens of
   * their own. It used to be stored in plain text, readable after sign-out.
   * Sent with a push so the server can register it on first sync. Since
   * FB-1b2 it's also the proof regenerateRecoveryCode gives /relink to replace
   * the server's code with a new one. Recovery itself never reads it: it
   * derives its proof from the code the user types. It can be opened only
   * while the account is unlocked. Absent on devices that joined by signing
   * in to a backup that has a code, and on accounts older than recovery codes.
   */
  recoveryTokenEnc?: string;
  /**
   * LEGACY: the same token in plain text, as devices stored it before FB-1b.
   * Never written any more. Read only to migrate it into recoveryTokenEnc on
   * the device's next unlock, and deleted in the same write.
   */
  recoveryTokenForSync?: string;
  /** Names the data key once it has been replaced, so a tab or a saved fingerprint unlock with the one before is told apart (docs/plans/older-data-keys.md). */
  dataKeyId?: string;
  /** The new data key while it's being replaced (lib/dataKey.ts). */
  nextDataKey?: import("./dataKey").NextDataKey;
  /** A recovery code made with a replacement is on its way to the person, who hasn't said it's saved (strengthenDataKey). */
  codeToSave?: true;
}

/** A record without the legacy plaintext token. Every writer of the token goes through this. */
function withoutLegacyToken(u: StoredUser): StoredUser {
  const { recoveryTokenForSync: _legacy, ...rest } = u;
  return rest;
}

/**
 * Moves a pre-FB-1b plaintext token into recoveryTokenEnc, under `dek` (this
 * account's own data key, already unlocked by the caller). The plaintext goes
 * only after the sealed copy has been opened again and matched, in the same
 * write that stores it. Any failure leaves the record exactly as it was, so
 * the token is never lost and the next unlock tries again.
 */
/**
 * Encrypted server backup (owner, 23 Dec 2026; docs/plans/encrypted-backup.md): while a password or a recovery code is
 * in hand, this device keeps the wrap keys made from it (and a backup key a read just opened), sealed under its data
 * key, so it can open and seal the server copy later. Never fails the step it rides on: without them the next upload
 * goes as before, and the server refuses it over a sealed copy, which asks for a sign-in here.
 */
async function keepBackupKeys(
  userId: string, dek: Uint8Array, email: string, s: { password?: string; recoveryCode?: string }, opened?: { bk: Uint8Array; wraps: BackupWraps },
): Promise<void> {
  try {
    await storeBackupSecrets(userId, dek, email, s);
    if (opened) await adoptBackupKey(userId, dek, opened.bk, opened.wraps);
  } catch { /* storage refused: the next sign-in tries again */ }
}

async function migrateLegacyRecoveryToken(userId: string, dek: Uint8Array): Promise<void> {
  const user = getUsers().find((u) => u.id === userId);
  const legacy = user?.recoveryTokenForSync;
  if (!user || !legacy) return;
  try {
    const sealed = await sealWithDek(dek, legacy);
    if ((await openWithDek(dek, sealed)) !== legacy) return;
    putUsers(getUsers().map((u) => (u.id === userId ? withoutLegacyToken({ ...u, recoveryTokenEnc: sealed }) : u)));
  } catch {
    // Left as it was: the plaintext still works, and the next unlock retries.
  }
}

export interface Session {
  userId: string;
  email:  string;
  name:   string;
}

// PBKDF2-SHA256 with a random per-account salt, so a leaked essa_users_v1
// blob can't be cracked with a lookup table and is slow to brute-force.
// Stored as "pbkdf2:<saltB64>:<hashB64>", then ":<rounds>" on one that says how many it took (roundsOf).
async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const rounds = newLockRounds();
  const bits = await deriveBits(password, salt, rounds);
  return `pbkdf2:${b64(salt)}:${b64(new Uint8Array(bits))}:${rounds}`;
}

/** How many rounds a stored hash took: its fourth part, when it has one. */
function hashRounds(stored: string): number {
  const said = stored.split(":")[3] ?? "";
  return roundsOf(/^\d+$/.test(said) ? Number(said) : undefined);
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, saltB64, hashB64] = stored.split(":");
  if (!saltB64 || !hashB64) return false;
  const salt = unb64(saltB64);
  const bits = await deriveBits(password, salt, hashRounds(stored));
  return constantTimeEqual(b64(new Uint8Array(bits)), hashB64);
}

// Plain `===` on a derived hash short-circuits at the first mismatched
// character, so comparison time can correlate with how many leading bytes
// match. Both compared strings are fixed-length (base64 of a fixed digest
// size), so the length check below leaks nothing that isn't already public.
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function deriveBits(password: string, salt: Uint8Array, iterations: number): Promise<ArrayBuffer> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"],
  );
  return crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    keyMaterial,
    256,
  );
}

// Legacy djb2 hash — kept only to verify + silently upgrade pre-existing
// accounts on their next successful sign-in. Never used for new accounts.
function legacyHashPw(pw: string): string {
  let h = 5381;
  for (let i = 0; i < pw.length; i++) h = (Math.imul(h, 33) ^ pw.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/**
 * The accounts on this device. The list holds the keys that open each account's data, so what can't be read of it is
 * never taken for an empty list and written over (docs/plans/four-from-the-list.md, 1): `unreadText` is a list that
 * can't be read at all, `brokenRows` the rows of one that can.
 */
function readUserList(): { users: StoredUser[]; brokenRows: unknown[]; unreadText: string | null } {
  let raw: string | null;
  try { raw = localStorage.getItem(USERS_KEY); } catch { raw = null; }
  const list = { users: [] as StoredUser[], brokenRows: [] as unknown[], unreadText: null as string | null };
  if (raw === null || raw.trim() === "") return list;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return { ...list, unreadText: raw }; }
  if (parsed === null) return list;
  if (!Array.isArray(parsed)) return { ...list, unreadText: raw };
  for (const row of parsed as (Partial<StoredUser> | null)[]) {
    if (typeof row?.id === "string" && typeof row.email === "string") list.users.push(row as StoredUser);
    else list.brokenRows.push(row);
  }
  return list;
}

function getUsers(): StoredUser[] {
  return readUserList().users;
}

/** Whether any of the device's account list can't be read. */
function accountsUnread(): boolean {
  const { brokenRows, unreadText } = readUserList();
  return unreadText !== null || brokenRows.length > 0;
}

/** Where a list that can't be read is kept before a new one replaces it, with the time it was kept. */
const KEPT_LIST_PREFIX = "essa_unreadable_users_";

/** Broken rows stay in the list as they are. Throws, with nothing replaced, when storage refuses to keep an unread list. */
function putUsers(users: StoredUser[]): void {
  const { brokenRows, unreadText } = readUserList();
  if (unreadText !== null) {
    if (users.length === 0) return;
    const kept = Object.keys(localStorage).some((k) => k.startsWith(KEPT_LIST_PREFIX) && localStorage.getItem(k) === unreadText);
    if (!kept) localStorage.setItem(`${KEPT_LIST_PREFIX}${new Date().toISOString()}`, unreadText);
  }
  localStorage.setItem(USERS_KEY, JSON.stringify([...users, ...brokenRows]));
}

/**
 * Changes one account's row, only while its data key is still the one `as` was read with: a lock made for a key that
 * another tab has replaced since would shut the data for good (docs/plans/older-data-keys.md). False when it isn't.
 */
function changeRow(as: StoredUser, change: (u: StoredUser) => StoredUser): boolean {
  const same = (u: StoredUser) => u.id === as.id && u.dataKeyId === as.dataKeyId && u.nextDataKey?.id === as.nextDataKey?.id;
  const users = getUsers();
  if (!users.some(same)) return false;
  putUsers(users.map((u) => (same(u) ? change(u) : u)));
  return true;
}
// Two tabs changing the same account's keys at the same moment. Wording drafted for the owner's word.
const CHANGED_IN_ANOTHER_TAB = later("This account changed in another tab at the same moment, so nothing was changed here. Reload ESSA and try again.");
const RESET_BESIDE_ANOTHER_TAB = later("This account changed in another tab at the same moment. Its data is still here. Reload ESSA and sign in with your new password.");

/**
 * Delete account: what couldn't be read of the list goes too, kept copies included, once no data is left here of an
 * account the list doesn't name. Until then it may hold the only key to that data.
 */
function forgetUnreadAccounts(): void {
  const { users, brokenRows, unreadText } = readUserList();
  const known = users.map((u) => u.id);
  const keys = Object.keys(localStorage);
  const keptLists = keys.filter((k) => k.startsWith(KEPT_LIST_PREFIX));
  const nobodys = (k: string) =>
    (k.startsWith("essa_data_") && !known.some((id) => k === `essa_data_${id}`)) ||
    (k.startsWith("essa_unreadable_") && !keptLists.includes(k) && !known.some((id) => k.startsWith(`essa_unreadable_${id}_`)));
  if (keys.some(nobodys)) return;
  for (const k of keptLists) localStorage.removeItem(k);
  if (unreadText !== null || brokenRows.length > 0) localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

// Wording drafted for the owner's word.
export const ACCOUNTS_UNREAD = later("ESSA couldn't read the list of accounts on this device, so it couldn't look for yours here, and no backup opened with these details. Nothing has been deleted, so don't clear this browser's data. Reload first: an update may fix it.");
export const ACCOUNTS_UNREAD_SIGN_UP = later("ESSA couldn't read the list of accounts on this device. Data already saved here stays, but a new account won't show it. If you have a backup, press Cancel and sign in instead.\n\nCreate a new account anyway?");
const CANCELLED = later("Cancelled — nothing on this device was changed.");

/** "No account found" is only true of a list that was read. */
function noAccountText(error: string): string {
  return error.startsWith("No account found with this email") && accountsUnread() ? ACCOUNTS_UNREAD : error;
}

/** Whether this device already has an account under this address, which signUp refuses. */
export function accountHere(email: string): boolean {
  return getUsers().some((u) => u.email.toLowerCase() === email.toLowerCase().trim());
}

export async function signUp(
  email: string, name: string, password: string,
): Promise<{ ok: true; recoveryCode: string } | { ok: false; error: string }> {
  if (!email.trim() || !name.trim() || !password) return { ok: false, error: later("All fields are required.") };
  // The server's sync API validates email format strictly (zod's .email()) —
  // without a matching check here, someone could sign up locally with a
  // non-standard string ("test", "admin@localhost") that works fine until
  // their first sync attempt, which would then fail with a confusing 422
  // for a problem that traces back to account creation, not sync itself.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return { ok: false, error: later("Enter a valid email address.") };
  if (password.length < 10) return { ok: false, error: later("Password must be at least 10 characters.") };
  const users = getUsers();
  if (accountHere(email))
    return { ok: false, error: later("An account with this email already exists.") };
  if (accountsUnread() && !confirm(said(ACCOUNTS_UNREAD_SIGN_UP))) return { ok: false, error: CANCELLED };

  // The account id doubles as the salt for every KEK derivation (see
  // crypto.ts) — it needs real entropy, not just uniqueness. Math.random()
  // isn't a CSPRNG and would weaken that salt, so a browser/context missing
  // crypto.randomUUID (very old browser, or non-HTTPS) fails loudly here
  // rather than silently signing up with a weaker security foundation.
  if (!crypto.randomUUID) return { ok: false, error: later("This browser doesn't support the security features ESSA needs. Please use an up-to-date browser over HTTPS.") };
  const id = crypto.randomUUID();
  const normalizedEmail = email.toLowerCase().trim();
  const { createEnvelopes, deriveRecoveryToken } = await import("./crypto");
  const [{ wrappedPassword, wrappedRecovery, recoveryCode, dek }, pwHash] = await Promise.all([
    createEnvelopes(password, id),
    hashPassword(password),
  ]);
  // Kept so a future sync push can register it server-side (see
  // syncService.ts). Sealed under the new account's own data key, because
  // it's the secret /relink checks, not a harmless derivation (SEC-01).
  const recoveryTokenEnc = await sealWithDek(dek, await deriveRecoveryToken(recoveryCode, normalizedEmail));

  putUsers([...users, {
    id,
    email:     normalizedEmail,
    name:      name.trim(),
    pwHash,
    createdAt: new Date().toISOString(),
    isAdmin:   users.length === 0, // first account registered is admin
    wrappedDekPassword: wrappedPassword,
    wrappedDekRecovery: wrappedRecovery,
    recoveryTokenEnc,
  }]);
  await keepBackupKeys(id, dek, normalizedEmail, { password, recoveryCode });
  return { ok: true, recoveryCode };
}

/**
 * Handles signIn's "no local account for this email" case. Derives the sync
 * token straight from the entered password (same derivation initSyncToken
 * uses) and tries a pull with it — the server only accepts a pull whose
 * token matches what a previous push registered, so a successful pull is
 * itself proof this is the right password for a real, previously-synced
 * account. On success, provisions a brand-new local account for this
 * device (a fresh device always needs its own local DEK envelope; only the
 * plaintext sync backup is portable) and adopts the pulled data as-is, the
 * same end state "sign up, then Pull" already produces manually.
 */
// ERR-05 (session 22; approved and merged in session 23, b173718): a failure, by its cause, in the user's words. Each
// was "(<developer text>). Check your connection and try again.", a server error too.
// The connection is named only when the server couldn't be reached; otherwise
// the server's own sentence is passed on as written.
const verifyFailed = (r: { error: string; unreachable?: boolean }) =>
  r.unreachable ? t("Couldn't verify your account: the server couldn't be reached. If you're online, it may be starting up: try again in a minute.") : `${t("Couldn't verify your account right now.")} ${said(r.error)}`;
const resetFailed = (r: { error?: string; unreachable?: boolean }) =>
  r.unreachable ? t("Couldn't reach the server, so your password wasn't reset. If you're online, it may be starting up: try again in a minute.") : `${t("Your password wasn't reset.")} ${said(r.error ?? "")}`.trimEnd();
/** An encrypted backup's reset whose answer never came: the same code works either way (a draft). */
const RESET_UNCERTAIN = later("The server didn't answer, so your password may or may not have been reset. Try again in a minute with the same recovery code.");

/** The server handed the copy over, so it accepted the password; the copy is what's damaged (a draft). */
const damagedAtSignIn = (r: { error: string }) => t("Your password is right, but {reason}", { reason: said(r.error) });

/** An encrypted copy's locks for new credentials, or "damaged" when the copy itself is why nothing here opens it. */
async function newWraps(copy: SealedCopy, email: string, here: { userId: string; dek: Uint8Array } | null, next: { password?: string; recoveryCode?: string }, unlock?: BackupUnlock) {
  return (await rewrapSealedCopy(copy, email, here, next, unlock)) ?? ((await sealedCopyDamaged(copy, email, here, unlock)) ? "damaged" as const : null);
}

async function signInFromSync(
  email: string, password: string,
): Promise<{ ok: true; session: Session; recoveryCode?: string } | { ok: false; error: string }> {
  if (!password) return { ok: false, error: later("No account found with this email.") };
  const normalizedEmail = email.toLowerCase().trim();
  const { initSyncToken, createEnvelopes, activateSessionKey, deriveRecoveryToken } = await import("./crypto");
  await initSyncToken(password, normalizedEmail);
  const { pullFromServer } = await import("./syncService");
  const pulled = await pullFromServer(normalizedEmail, { unlock: { password } });
  if (!pulled.ok) {
    // SEC-07 (session 25, item 4b; merged in session 28): a locked account's sentence, as the server words it.
    if (pulled.accountLocked) return { ok: false, error: pulled.error };
    if (pulled.cannotOpen) return { ok: false, error: pulled.error }; // encrypted server backup: its own sentence
    if (pulled.unreadable) return { ok: false, error: damagedAtSignIn(pulled) };
    // Distinguish the three real cases instead of one blanket message: the
    // server's /pull already tells them apart (404 = nothing registered
    // for this email at all, 401 = registered but this token, i.e. this
    // password, doesn't match it), and conflating "wrong password" with
    // "no account anywhere" sends someone with a typo down the wrong path
    // (trying to sign up fresh) instead of the right one (retyping it).
    if (pulled.error.includes("Invalid sync credentials")) {
      return { ok: false, error: later("Incorrect password for this email.") };
    }
    if (pulled.error.includes("No data on server yet") || pulled.error.includes("No sync data found") || pulled.error.includes("no sync credentials registered")) {
      return { ok: false, error: later("No account found with this email. Check the email, or sign up if this is your first time.") };
    }
    return { ok: false, error: verifyFailed(pulled) };
  }

  // 2.4.37: this browser may already hold real data under some OTHER local
  // account whose own confirmCutoverDate/etc. this pull-triggered path knows
  // nothing about -- but more importantly, if `essa_users_v1` lost track of
  // THIS email's own prior local record (a private window, a cleared
  // browser, a session hiccup), the device can still be sitting on real
  // data that a silent restore would orphan or feel like it erased. No
  // specific userId is established yet at this point in the flow, so this
  // is the coarse check -- see hasAnyLocalData's own comment for the
  // false-positive tradeoff. Confirmed live: this exact gap, unguarded,
  // silently reverted a real debt payment and ~12 transactions (2.4.33).
  const { confirmOverwriteIfNeeded } = await import("./syncService");
  if (!(await confirmOverwriteIfNeeded(undefined, t("your account on the server")))) {
    return { ok: false, error: CANCELLED };
  }

  if (!crypto.randomUUID) return { ok: false, error: later("This browser doesn't support the security features ESSA needs. Please use an up-to-date browser over HTTPS.") };
  const id = crypto.randomUUID();
  const [{ wrappedPassword, wrappedRecovery, recoveryCode, dek }, pwHash] = await Promise.all([
    createEnvelopes(password, id),
    hashPassword(password),
  ]);
  const name = pulled.data.userName || normalizedEmail.split("@")[0];
  const users = getUsers();
  putUsers([...users, {
    id,
    email:     normalizedEmail,
    name,
    pwHash,
    createdAt: new Date().toISOString(),
    isAdmin:   users.length === 0,
    wrappedDekPassword: wrappedPassword,
    wrappedDekRecovery: wrappedRecovery,
    // The code shown below when the backup has none: the next upload registers it.
    ...(pulled.hasRecoveryCode ? {} : { recoveryTokenEnc: await sealWithDek(dek, await deriveRecoveryToken(recoveryCode, normalizedEmail)) }),
  }]);

  const session: Session = { userId: id, email: normalizedEmail, name };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  clearSyncRefused(session.userId); // SEC-07 amended (session 26): the server accepted this sign-in or recovery
  activateSessionKey(dek, { userId: id });
  // Encrypted server backup: this device's code becomes the server's only when the server has none.
  await keepBackupKeys(id, dek, normalizedEmail, { password, ...(pulled.hasRecoveryCode ? {} : { recoveryCode }) }, pulled.opened);

  const { saveData } = await import("./localData");
  await saveData({ ...pulled.data, userName: name }, id);
  // Plan H 5b: stored, so this is the last sync the next merge compares against.
  await (await import("./syncSeen")).saveSeen(id, pulled.data);
  // DI-16: and its time, for this account (the pull ran before the account existed here).
  // Session 11, item 5 (owner): storage refusing the time doesn't undo the sign-in: the
  // data is stored, nothing throws, and the time simply isn't recorded (the next push merges).
  (await import("./syncService")).recordRestoreStored(id, pulled.syncedAt);
  // Session 7: a joining device takes the copy's clash records as already shown.
  await (await import("./clashNotice")).takeUnseenClashes(id, pulled.data, undefined, { firstSync: true });

  // This device still needs its own local wrapped-DEK envelope (created
  // above) to unlock its own encrypted storage later, but only surface the
  // fresh recovery code -- and so only show the "save this" modal -- when
  // the account doesn't already have one registered server-side. Otherwise
  // every subsequent device shows a brand-new code forever, not once.
  return { ok: true, session, recoveryCode: pulled.hasRecoveryCode ? undefined : recoveryCode };
}

export async function signIn(
  email: string, password: string,
): Promise<{ ok: true; session: Session; recoveryCode?: string } | { ok: false; error: string; staleDevice?: true }> {
  const user = getUsers().find((u) => u.email === email.toLowerCase().trim());
  // No local account for this email on this device — the common case is a
  // second device (new phone) for an email that's only ever signed up
  // elsewhere. There's no local password hash to check yet, but a
  // successful pull using the password-derived sync token is equally
  // strong proof the password is correct: a wrong password derives a
  // different token and the server rejects it. See signInFromSync.
  if (!user) {
    const joined = await signInFromSync(email, password);
    return joined.ok ? joined : { ok: false, error: noAccountText(joined.error) };
  }

  let valid: boolean;
  if (user.pwHash.startsWith("pbkdf2:")) {
    valid = await verifyPassword(password, user.pwHash);
  } else {
    // Pre-existing account from before PBKDF2 hashing. legacyHashPw is a
    // 32-bit unsalted checksum — too weak to trust on its own (brute-forceable
    // in well under a minute), and a "successful" match here used to
    // immediately overwrite the account's password hash AND re-derive/persist
    // its encryption key from whatever string was entered, so a forged
    // collision could permanently corrupt a real user's data with no way
    // back. Use it only as a cheap pre-filter, then require the candidate
    // password to actually decrypt this account's real stored data before
    // trusting it (verifyLegacyPassword returns null only when there's no
    // stored data yet to check against — the one case with nothing at stake).
    // AUD-16 (external audit, 2026-08-28): plain === short-circuits at the
    // first mismatched character; constantTimeEqual is what every other
    // secret comparison in this file already uses.
    const quickCheck = constantTimeEqual(legacyHashPw(password), user.pwHash);
    if (!quickCheck) return { ok: false, error: later("Incorrect password.") };
    const { verifyLegacyPassword } = await import("./crypto");
    const verified = await verifyLegacyPassword(password, user.id);
    // verified === null means there's no stored encrypted data to check the
    // candidate password against at all (this device's legacy account was
    // never actually used) — deliberately still let sign-in proceed rather
    // than permanently lock out that edge case (this account predates
    // recovery codes too, so there'd be no way back in otherwise). Written
    // as an explicit === true || === null rather than the equivalent
    // !== false, since a reader skimming this needs "null is intentionally
    // accepted" to be obvious, not an inference from what it isn't. Still
    // upgrading pwHash here (not gating it on verified === true) is also
    // deliberate: quickCheck alone is a weak, brute-forceable checksum, but
    // leaving the account on that same weak format forever so this
    // hypothetical attacker's one shot is "safer" is backwards — it would
    // leave every future sign-in attempt exposed to the identical gap
    // instead of closing it after this one.
    valid = verified === true || verified === null;
    if (valid) {
      const upgraded = await hashPassword(password);
      putUsers(getUsers().map((u) => (u.id === user.id ? { ...u, pwHash: upgraded } : u)));
    }
  }
  if (!valid) return staleDeviceCheck(user, password);

  const { unwrapWithPassword, migrateLegacyEnvelope, activateSessionKey, initSyncToken } = await import("./crypto");

  // Independent of the DEK unwrap/migration below (only needs password +
  // email) — kick it off concurrently instead of waiting for that first.
  const syncTokenPromise = initSyncToken(password, user.email);

  let dek: Uint8Array | null;
  let recoveryCode: string | undefined;
  let row = user;
  if (user.wrappedDekPassword) {
    dek = await unwrapWithPassword(password, user.id, user.wrappedDekPassword);
    if (!dek) return { ok: false, error: later("Could not unlock your data. Try again or use account recovery.") };
    if (user.nextDataKey) ({ dek, user: row } = await settleDataKey(user, password, dek));
  } else {
    // Pre-existing account from before recovery codes — migrate now that we
    // have the password. Existing encrypted data decrypts unchanged since
    // the DEK equals what already protected it (see migrateLegacyEnvelope).
    const migrated = await migrateLegacyEnvelope(password, user.id);
    dek = migrated.dek;
    recoveryCode = migrated.recoveryCode;
    putUsers(getUsers().map((u) => (u.id === user.id
      ? { ...u, wrappedDekPassword: migrated.wrappedPassword, wrappedDekRecovery: migrated.wrappedRecovery }
      : u)));
  }

  await syncTokenPromise;
  const session: Session = { userId: user.id, email: user.email, name: user.name };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  // Session 27, item 1 (owner): a local sign-in doesn't clear the stop; only one the server accepted does.
  activateSessionKey(dek, { userId: user.id, keyId: row.dataKeyId });
  // FB-1b: this device's first unlock since the change -- move any plaintext
  // recovery token into its encrypted form while the key is here to do it.
  await migrateLegacyRecoveryToken(user.id, dek);
  // Encrypted server backup: the password's wrap key, while the password is here; a stop that was only for the
  // encrypted copy lifts, since this device can open it now.
  await keepBackupKeys(user.id, dek, user.email, { password });
  await strengthenDeviceLock(row, password, dek);
  clearBackupSealedStop(user.id);
  if (stopMayBeFromOldTab(user.id)) await askServerAgain(user, password);
  if (recoveryCode) await replaceDataKey(user.id, password, recoveryCode); // the key made from the password, with the first code
  return { ok: true, session, recoveryCode };
}

/**
 * A replacement of this account's data key that was cut short is finished or dropped (lib/dataKey.ts), with the password's
 * lock made again for the key that stays. Returns that key, and the row as it's now stored. If storage refuses, the row
 * still holds both keys and the next sign-in tries again.
 */
async function settleDataKey(user: StoredUser, password: string, dek: Uint8Array): Promise<{ dek: Uint8Array; user: StoredUser }> {
  const settled = await settledKey(user, dek);
  if (settled.user === user) return settled;
  const row = { ...settled.user, wrappedDekPassword: await rewrapPasswordOnly(settled.dek, password, user.id) };
  await lockTheRest(user.id, dek, settled.dek);
  try {
    changeRow(user, () => row);
    return { dek: settled.dek, user: row };
  } catch { return { dek: settled.dek, user }; }
}

/**
 * Replaces this device's data key with a new random one, while the password and the account's recovery code are in hand
 * (docs/plans/older-data-keys.md; `recoveryCode` null: newDataKey). The row holds the new key before anything is locked
 * with it, and the data, the rest and the row's new locks are written in one go. False when it wasn't done, and then the
 * key before it still opens everything.
 */
async function replaceDataKey(userId: string, password: string, recoveryCode: string | null): Promise<boolean> {
  let starting: StoredUser | null = null;
  let dataMoved = false;
  try {
    const row = getUsers().find((u) => u.id === userId);
    if (!row?.wrappedDekPassword || row.nextDataKey) return false;
    const dek = await unwrapWithPassword(password, userId, row.wrappedDekPassword);
    const made = dek && await newDataKey(row, dek, password, recoveryCode);
    if (!made) return false;
    const { betweenSaves, relockedHere, listKeptCopies } = await import("./localData");
    await giveKeptCopiesTheirLocks(row, dek, listKeptCopies(userId).map((c) => c.key));
    if (!changeRow(row, (u) => ({ ...u, nextDataKey: made.next }))) return false;
    const mine = (starting = { ...row, nextDataKey: made.next });
    await betweenSaves(userId, async () => {
      for (let tries = 0; tries < 5 && !dataMoved; tries++) {
        const items = await relockItems(userId, dek, made.dek);
        if (!items || getUsers().find((u) => u.id === userId)?.nextDataKey?.id !== made.next.id) return;
        // Nothing is awaited from here to the end of this turn.
        const held = getActiveDek();
        if (!putRelocked(items, userId)) continue;
        dataMoved = true;
        for (const i of items) if (i.key === `essa_data_${userId}`) relockedHere(userId, i.from, i.to);
        let keyId: string | undefined;
        try { if (changeRow(mine, (u) => withNextKey(u, made.next))) keyId = made.next.id; } catch { /* the row still holds both keys: the next sign-in finishes it */ }
        if (getSession()?.userId === userId && held && b64(held) === b64(dek)) activateSessionKey(made.dek, { userId, keyId });
      }
    });
  } catch { /* storage or the browser's encryption refused */ }
  if (!dataMoved && starting) {
    try { changeRow(starting, ({ nextDataKey: _dropped, ...u }) => u); } catch { /* the next sign-in drops it */ }
  }
  return dataMoved;
}

/**
 * The stop may have been set by a tab still open with the password this device had before (stopMayBeFromOldTab). The
 * password just typed opened this device, so the server is asked about it: accepted, backup goes on. Without an answer in
 * a few seconds, the next sign-in asks.
 */
async function askServerAgain(user: StoredUser, password: string): Promise<void> {
  const { pullFromServer } = await import("./syncService");
  const r = await pullFromServer(user.email, { timeoutMs: 8_000, unlock: { password } });
  if (r.ok) clearSyncRefused(user.id);
  if (r.ok || r.credentialsRefused) forgetPasswordChangedHere(user.id);
}

/**
 * A lock made with fewer rounds than a new one gets is made again, while the password is here
 * (docs/plans/stronger-passwords.md). The hash and the envelope change in one write, once the new envelope has been opened
 * again and matched, and only if they're still the ones this sign-in read. Anything else leaves them as they were: they
 * still work, and the next sign-in tries again.
 */
async function strengthenDeviceLock(user: StoredUser, password: string, dek: Uint8Array): Promise<void> {
  const now = user.wrappedDekPassword;
  if (!now || user.nextDataKey || (hashRounds(user.pwHash) >= newLockRounds() && roundsOf(now.rounds) >= newLockRounds())) return;
  try {
    const [pwHash, wrappedDekPassword] = await Promise.all([hashPassword(password), rewrapPasswordOnly(dek, password, user.id)]);
    const opened = await unwrapWithPassword(password, user.id, wrappedDekPassword);
    if (!opened || b64(opened) !== b64(dek)) return;
    const same = (u: StoredUser) => u.id === user.id && u.pwHash === user.pwHash && u.wrappedDekPassword?.ct === now.ct;
    const users = getUsers();
    if (users.some(same)) putUsers(users.map((u) => (same(u) ? { ...u, pwHash, wrappedDekPassword } : u)));
  } catch { /* storage refused */ }
}

// ── Session 27, item 1 (owner; merged in session 28): a stale device and the new password ──
// This device's data is locked under its own data key (DEK), wrapped under
// the password it last used. After a reset on another device the new password
// unlocks nothing here and the old one derives a token the server refuses. A
// password the local check refuses is asked of the server once, when this
// device has synced this account before or was stopped for its credentials
// (so a typo on a device that never synced stays local). Accepted, the page
// asks for the previous password (updateDevicePassword) or starts from the
// backup (restartDeviceFromServer). Nothing is written until then.
const PREVIOUS_PASSWORD_WRONG = later("That isn't the password this device used before."); // prompt A's error (approved in session 28)

type ServerCheck = Awaited<ReturnType<typeof import("./syncService").pullFromServer>>;

/** One pull with the token this password derives. The token is kept only when the server accepts it. */
async function serverAccepts(email: string, password: string): Promise<ServerCheck> {
  const { initSyncToken, clearSyncToken } = await import("./crypto");
  await initSyncToken(password, email);
  const { pullFromServer } = await import("./syncService");
  const pulled = await pullFromServer(email, { unlock: { password } });
  if (!pulled.ok) clearSyncToken();
  return pulled;
}

/** What a refused or failed check says: the existing sentences only. */
function staleCheckFailed(r: Exclude<ServerCheck, { ok: true }>): string {
  if (r.unreachable) return verifyFailed(r);
  if (r.accountLocked) return r.error; // SEC-07's approved sentence
  if (r.cannotOpen) return r.error; // encrypted server backup: its own sentence
  if (r.unreadable) return damagedAtSignIn(r);
  if (r.credentialsRefused || r.notFound || r.error.includes("Invalid sync credentials")) return later("Incorrect password.");
  return verifyFailed(r);
}

async function staleDeviceCheck(user: StoredUser, password: string): Promise<{ ok: false; error: string; staleDevice?: true }> {
  // The sync time syncService records per account (recordSyncTime): this device has synced this account.
  let synced = false;
  try { synced = localStorage.getItem(`essa_last_sync_${user.id}`) !== null; } catch { /* unknown: treat as not synced */ }
  if (!synced && !isSyncRefused(user.id)) return { ok: false, error: later("Incorrect password.") };
  const r = await serverAccepts(user.email, password);
  if (r.ok) return { ok: false, error: "", staleDevice: true };
  return { ok: false, error: staleCheckFailed(r) };
}

/**
 * Path 1: the previous password, so nothing on this device is lost. It unwraps
 * this device's DEK; the server must still accept the new password; then only
 * the password side is rewrapped under the new one. The DEK, the recovery
 * envelope and every record it encrypts are untouched (the data record isn't
 * rewritten). The stop clears: the server accepted.
 */
export async function updateDevicePassword(
  email: string, newPassword: string, previousPassword: string,
): Promise<{ ok: true; session: Session } | { ok: false; error: string }> {
  forgetDeviceUnlockFor(email); // app plan item 3: the password changes, so the phone's saved backup token is stale
  const user = getUsers().find((u) => u.email === email.toLowerCase().trim());
  if (!user || !user.wrappedDekPassword || !user.pwHash.startsWith("pbkdf2:")) return { ok: false, error: later("Incorrect password.") };
  if (!(await verifyPassword(previousPassword, user.pwHash))) return { ok: false, error: PREVIOUS_PASSWORD_WRONG };
  const { unwrapWithPassword, rewrapPasswordOnly, activateSessionKey } = await import("./crypto");
  const held = await unwrapWithPassword(previousPassword, user.id, user.wrappedDekPassword);
  if (!held) return { ok: false, error: PREVIOUS_PASSWORD_WRONG };
  const { dek, user: row } = await settledKey(user, held);
  const check = await serverAccepts(user.email, newPassword);
  if (!check.ok) return { ok: false, error: staleCheckFailed(check) };
  const [wrappedDekPassword, pwHash] = await Promise.all([rewrapPasswordOnly(dek, newPassword, user.id), hashPassword(newPassword)]);
  await lockTheRest(user.id, held, dek);
  if (!changeRow(user, (u) => ({ ...(user.nextDataKey ? row : u), pwHash, wrappedDekPassword }))) return { ok: false, error: CHANGED_IN_ANOTHER_TAB };
  const session: Session = { userId: user.id, email: user.email, name: user.name };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  clearSyncRefused(session.userId); // the server accepted the new password
  activateSessionKey(dek, { userId: user.id, keyId: (user.nextDataKey ? row : user).dataKeyId });
  await migrateLegacyRecoveryToken(user.id, dek);
  await keepBackupKeys(user.id, dek, user.email, { password: newPassword }, check.opened);
  return { ok: true, session };
}

/**
 * Path 2: no previous password. This device's record and its two old key
 * envelopes are kept first, byte for byte, under the kept-copy keys (still
 * openable with the old password; Erase and Delete account remove them, as
 * any kept copy). Only then does the device start from the server copy, like
 * a joining device, under a new DEK and the new password. A kept copy that
 * can't be written stops it before anything is replaced.
 */
export async function restartDeviceFromServer(
  email: string, newPassword: string,
): Promise<{ ok: true; session: Session; recoveryCode?: string } | { ok: false; error: string }> {
  forgetDeviceUnlockFor(email); // app plan item 3: the password changes, so the phone's saved backup token is stale
  const user = getUsers().find((u) => u.email === email.toLowerCase().trim());
  if (!user) return { ok: false, error: later("Incorrect password.") };
  const check = await serverAccepts(user.email, newPassword);
  if (!check.ok) return { ok: false, error: staleCheckFailed(check) };
  try { await keepRecordAndLocks(user); }
  catch (err) {
    const { saveFailureKind, SAVE_FAILURE_REASON } = await import("./localData");
    return { ok: false, error: `${t("Couldn't save the server's copy on this device.")} ${SAVE_FAILURE_REASON[saveFailureKind(err)]} ${t("Nothing was changed.")}` };
  }
  const { createEnvelopes, activateSessionKey, deriveRecoveryToken } = await import("./crypto");
  const [{ wrappedPassword, wrappedRecovery, recoveryCode, dek }, pwHash] = await Promise.all([createEnvelopes(newPassword, user.id), hashPassword(newPassword)]);
  const name = check.data.userName || user.name;
  const dataKeyId = crypto.randomUUID();
  // The code shown when the backup has none: the next upload registers it.
  const recoveryTokenEnc = check.hasRecoveryCode ? undefined : await sealWithDek(dek, await deriveRecoveryToken(recoveryCode, user.email));
  putUsers(getUsers().map((u) => (u.id === user.id
    ? withoutLegacyToken({ ...u, name, pwHash, wrappedDekPassword: wrappedPassword, wrappedDekRecovery: wrappedRecovery, recoveryTokenEnc, dataKeyId, nextDataKey: undefined })
    : u)));
  const session: Session = { userId: user.id, email: user.email, name };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  clearSyncRefused(session.userId); // the server accepted the new password
  activateSessionKey(dek, { userId: user.id, keyId: dataKeyId });
  forgetBackupKeys(user.id); // sealed under the old data key, which this device no longer holds
  await keepBackupKeys(user.id, dek, user.email, { password: newPassword, ...(check.hasRecoveryCode ? {} : { recoveryCode }) }, check.opened);
  const { saveData, forgetTabView } = await import("./localData");
  forgetTabView(user.id); // kept above, and locked with the key before
  await saveData({ ...check.data, userName: name }, user.id);
  await (await import("./syncSeen")).saveSeen(user.id, check.data);
  (await import("./syncService")).recordRestoreStored(user.id, check.syncedAt);
  await (await import("./clashNotice")).takeUnseenClashes(user.id, check.data, undefined, { firstSync: true });
  return { ok: true, session, recoveryCode: check.hasRecoveryCode ? undefined : recoveryCode };
}

/**
 * docs/plans/change-password.md: a new password for the signed-in account. The current one is checked here first. The
 * server changes before this device does, so the two can't end with this device alone on the new one. The device then
 * changes in one write: its password hash and the lock on its data key. The data key, the data and the recovery code
 * stay. Stopped after the server's part, this device still opens with the old password, and signing in with the new one
 * finishes the change (staleDeviceCheck).
 */
export async function changePassword(
  userId: string, current: string, next: string,
): Promise<{ ok: true; fingerprintOff: boolean } | { ok: false; error: string }> {
  const { CHANGE_PASSWORD: SAYS } = await import("./passwordMessages");
  const refuse = (error: string) => ({ ok: false as const, error });
  const user = getUsers().find((u) => u.id === userId);
  if (!user || getSession()?.userId !== userId || !hasActiveKey() || !user.wrappedDekPassword || user.nextDataKey || !user.pwHash.startsWith("pbkdf2:")) return refuse(SAYS.locked);
  if (!(await verifyPassword(current, user.pwHash))) return refuse(SAYS.wrongCurrent);
  if (next.length < 10) return refuse(SAYS.tooShort);
  if (next === current) return refuse(SAYS.same);
  const dek = await unwrapWithPassword(current, user.id, user.wrappedDekPassword);
  if (!dek) return refuse(SAYS.locked);

  if (typeof navigator !== "undefined" && navigator.onLine === false) return refuse(SAYS.unreachable);

  // Everything this device will store is made before the server is asked.
  const tokens = async (password: string) => {
    const token = await deriveSyncToken(password, user.email);
    return { token, strongToken: await strongTokenFor(user.email, token) };
  };
  const [now, after, pwHash, wrappedDekPassword] = await Promise.all([
    tokens(current), tokens(next), hashPassword(next), rewrapPasswordOnly(dek, next, user.id),
  ]);
  const opened = await unwrapWithPassword(next, user.id, wrappedDekPassword);
  if (!opened || b64(opened) !== b64(dek)) return refuse(SAYS.locked);

  const { changePasswordOnServer, whileChangingPassword, pullFromServer } = await import("./syncService");
  return whileChangingPassword(async () => {
    const r = await changePasswordOnServer(user.email, now, after,
      (copy) => newWraps(copy, user.email, { userId, dek }, { password: next }, { password: current }));
    if (r.kind === "wrong-password") return refuse(SAYS.newerPassword);
    if (r.kind === "uncertain") return refuse(SAYS.noAnswer);
    if (r.kind === "cannot-open") return refuse(SAYS.cannotOpen);
    if (r.kind === "damaged") return refuse(SAYS.damaged);
    if (r.kind === "refused") return refuse(SAYS.refused(r.error));

    // The phone's saved backup token is the old password's.
    const { deviceUnlockAccount } = await import("./deviceUnlock");
    const fingerprintOff = deviceUnlockAccount()?.userId === userId;
    forgetDeviceUnlockFor(user.email);
    let notStored: string | null = null;
    try {
      if (getUsers().find((u) => u.id === userId)?.pwHash !== user.pwHash || !changeRow(user, (u) => ({ ...u, pwHash, wrappedDekPassword }))) throw new Error("changed meanwhile");
    } catch (err) {
      const { saveFailureKind, SAVE_FAILURE_REASON } = await import("./localData");
      notStored = SAVE_FAILURE_REASON[saveFailureKind(err)];
    }
    if (notStored !== null && r.kind === "no-copy") return refuse(SAYS.refused(notStored));
    // The copy's new lock is kept before the token, so nothing goes up with one and not the other.
    await keepBackupKeys(userId, dek, user.email, { password: next }, r.kind === "changed" ? r.rewrapped : undefined);
    try {
      restoreSyncToken(after.token);
      await strongTokenFor(user.email, after.token);
    } catch { /* storage refused: the next sign-in makes them */ }
    if (r.kind === "changed") {
      clearSyncRefused(userId);
      if (notStored === null) markPasswordChangedHere(userId);
      if (r.already) await pullFromServer(user.email); // reading takes the lock the copy already has
    }
    return notStored === null ? { ok: true as const, fingerprintOff } : refuse(SAYS.acceptedNotStored(notStored));
  });
}

/**
 * Session 28, item 3 (owner; merged in session 29): one kept copy opened with the password it
 * was locked with. Tried in order, reading only: the copy's own key envelopes
 * (a device that started from the backup, or was recovered), this account's
 * current password envelope (an ERR-04 copy written under the current key),
 * then the pre-envelope legacy key. Null when none opens it.
 */
export async function openKeptCopy(userId: string, key: string, password: string): Promise<string | null> {
  const raw = localStorage.getItem(key);
  if (raw === null || !password) return null;
  const { unwrapWithPassword, openWithDek, legacyKey } = await import("./crypto");
  type Locks = Pick<StoredUser, "wrappedDekPassword" | "nextDataKey">;
  let own: Locks | null = null;
  try { own = JSON.parse(localStorage.getItem(`${key}_envelopes`) ?? "null"); } catch { own = null; }
  const user = getUsers().find((u) => u.id === userId);
  const candidates: (() => Promise<Uint8Array | null>)[] = [];
  const locksOf = (row: Locks | null | undefined) => [row?.wrappedDekPassword, row?.nextDataKey?.wrappedDekPassword].filter((l): l is NonNullable<typeof l> => l !== undefined);
  for (const lock of [...locksOf(own), ...locksOf(user)]) candidates.push(() => unwrapWithPassword(password, userId, lock));
  candidates.push(() => legacyKey(password, userId));
  for (const next of candidates) {
    const dek = await next();
    if (!dek) continue;
    const plain = await openWithDek(dek, raw);
    if (plain !== null) return plain;
  }
  return null;
}

/**
 * Issues a fresh recovery code for the CURRENTLY signed-in account, for a
 * user who lost/never saved the original and wants a new one while they
 * still know they're safely logged in — not a password reset, and doesn't
 * need one: it only re-wraps the already-unlocked session DEK under a new
 * code, using getActiveDek() rather than the plaintext password (which a
 * normal signed-in session never has lying around to begin with). The
 * original code cannot be recovered or displayed again by design — it was
 * never stored anywhere, only used once to derive a wrapping key — so this
 * is the only way back for someone who's lost it, not a workaround for one.
 *
 * FB-1b2 (SEC-09): SERVER FIRST, AND THE CODE IS SHOWN ONLY ON SUCCESS.
 * This used to re-wrap locally and leave Profile to push, and a push keeps an
 * already-registered recovery hash (server/src/routes/sync.ts:177). So with
 * backup on, the old code kept passing /relink and the new one, the one the
 * owner had just saved, failed. Now the new code exists in memory only until:
 *   - a server copy holds a code: /relink's existing old-token branch has
 *     replaced it (sync.ts:309-318), with this device's stored token as the
 *     proof and the password token the probe just proved current; or
 *   - there's no server copy for the code to matter to.
 * Every other outcome refuses, writes nothing anywhere, and says why. Relink
 * is never called without a server row, so its fresh-registration branch
 * (2.4.160) is never reached from here.
 *
 * It ALWAYS asks the server, whatever the recorded backup state (owner,
 * 2026-10-06). This device can never know that nothing exists: another
 * device can create a copy at any time. It's a rare, explicit action, unlike
 * COPY-11's background request. The wording is in recoveryMessages.ts.
 */
export async function regenerateRecoveryCode(
  userId: string,
): Promise<{ ok: true; recoveryCode: string; note?: string } | { ok: false; error: string }> {
  const { getActiveDek, rewrapRecoveryOnly, deriveRecoveryToken, getSyncToken } = await import("./crypto");
  const { REGENERATE } = await import("./recoveryMessages");
  const locked = later("Your session isn't fully unlocked. Sign out and back in, then try again.");
  const dek = getActiveDek();
  if (!dek) return { ok: false, error: locked };
  const user = getUsers().find((u) => u.id === userId);
  if (!user) return { ok: false, error: later("Account not found.") };
  const { loadData, syncAllowed, saveFailureKind, SAVE_FAILURE_REASON } = await import("./localData");
  const data = await loadData(userId).catch(() => null);
  if (!data) return { ok: false, error: (await import("./loadFailure")).LOAD_FAILED };

  // In memory only, until the server has taken it or there's nothing there to take it.
  const { wrappedRecovery, recoveryCode } = await rewrapRecoveryOnly(dek, userId);
  const newToken = await deriveRecoveryToken(recoveryCode, user.email);
  const recoveryTokenEnc = await sealWithDek(dek, newToken);
  const keep = () => { if (!changeRow(user, (u) => withoutLegacyToken({ ...u, wrappedDekRecovery: wrappedRecovery, recoveryTokenEnc }))) throw new Error("changed meanwhile"); };
  const keepHereOnly = async (note: string): Promise<{ ok: true; recoveryCode: string; note: string } | { ok: false; error: string }> => {
    try { keep(); } catch (err) { return { ok: false, error: REGENERATE.notStored(SAVE_FAILURE_REASON[saveFailureKind(err)]) }; }
    await keepBackupKeys(userId, dek, user.email, { recoveryCode }); // encrypted server backup: the new code opens it too
    return { ok: true, recoveryCode, note };
  };

  const syncToken = getSyncToken();
  if (!syncToken) return { ok: false, error: locked };
  const { probeServerCopy, relinkSync } = await import("./syncService");
  const probe = await probeServerCopy(user.email);
  if (probe.kind === "unreachable") return { ok: false, error: REGENERATE.unreachable };
  if (probe.kind === "wrong-password") return { ok: false, error: REGENERATE.newerPassword };
  if (probe.kind === "none") return keepHereOnly(syncAllowed(data) ? REGENERATE.noCopyYet : REGENERATE.noServerCopy);
  // /relink refuses a row with no recovery hash whatever it's sent (sync.ts:301).
  if (probe.kind === "unregistered" || !probe.hasRecoveryCode) return { ok: false, error: REGENERATE.noCodeRegistered };

  const current = await getRecoveryTokenForSync(user.email);
  if (!current) return { ok: false, error: REGENERATE.notOnThisDevice };
  const relinked = await relinkSync(user.email, syncToken, newToken, current,
    (copy) => newWraps(copy, user.email, { userId, dek }, { recoveryCode }));
  if (relinked.cannotOpen) return { ok: false, error: REGENERATE.cannotOpen };
  if (relinked.unreadable) return { ok: false, error: REGENERATE.damaged };
  if (relinked.uncertain) return { ok: false, error: REGENERATE.noAnswer };
  if (!relinked.ok && relinked.noCopy) return keepHereOnly(syncAllowed(data) ? REGENERATE.noCopyYet : REGENERATE.noServerCopy);
  if (!relinked.ok) {
    return { ok: false, error: relinked.error?.includes("verify ownership") ? REGENERATE.notTheBackupsCode : REGENERATE.unreachable };
  }
  if (relinked.rewrapped) codeToConfirm = { email: user.email, token: newToken };
  // The server has it. A failed write here still shows the code, because it
  // works (see acceptedNotStored).
  try { keep(); } catch { return { ok: true, recoveryCode, note: REGENERATE.acceptedNotStored }; }
  await keepBackupKeys(userId, dek, user.email, { recoveryCode }, relinked.rewrapped); // encrypted server backup: the new code opens it too
  return { ok: true, recoveryCode };
}

/**
 * The new recovery code an encrypted backup just took, until the person says they've saved it. The code before it keeps
 * working on the server until then (docs/plans/sealed-backup-keys.md).
 */
let codeToConfirm: { email: string; token: string } | null = null;

/** The person has saved the new recovery code (RecoveryCodeModal's Continue): the one before it ends. */
export async function confirmRecoveryCodeSaved(): Promise<void> {
  const c = codeToConfirm;
  codeToConfirm = null;
  const userId = getSession()?.userId;
  if (userId) try { markCodeToSave(userId, false); } catch { /* storage refused: Home asks once more */ }
  if (c) await (await import("./syncService")).endOldRecoveryCode(c.email, c.token);
}

function markCodeToSave(userId: string, on: boolean): void {
  if (getUsers().some((u) => u.id === userId && !!u.codeToSave !== on)) {
    putUsers(getUsers().map((u) => (u.id === userId ? { ...u, codeToSave: on || undefined } : u)));
  }
}

/**
 * docs/plans/older-data-keys.md: Profile's button for an account whose data key was made from its password. The password
 * is checked here, a new recovery code is made as "Generate new recovery code" makes one (the server first), and then the
 * key is replaced and locked under both. When the backup's code came from another device, that one stays the account's
 * and none is shown. `recoveryCode` works whatever `replaced` says.
 */
export async function strengthenDataKey(
  userId: string, password: string,
): Promise<{ ok: true; replaced: boolean; recoveryCode?: string; note?: string; fingerprintOff: boolean } | { ok: false; error: string }> {
  const [{ STRONGER_KEY: SAYS }, { REGENERATE }] = await Promise.all([import("./strongerKeyMessages"), import("./recoveryMessages")]);
  const refuse = (error: string) => ({ ok: false as const, error });
  const user = getUsers().find((u) => u.id === userId);
  if (!user || getSession()?.userId !== userId || !hasActiveKey() || !user.wrappedDekPassword || user.nextDataKey || !user.pwHash.startsWith("pbkdf2:")) return refuse(SAYS.locked);
  if (!(await verifyPassword(password, user.pwHash))) return refuse(SAYS.wrongPassword);

  // Marked before the code exists: the app closed before it's shown leaves Home asking.
  try { markCodeToSave(userId, true); } catch { return refuse(SAYS.notReplaced); }
  const made = await regenerateRecoveryCode(userId);
  if (!made.ok && !user.codeToSave) markCodeToSave(userId, false);
  const codeElsewhere = !made.ok && (made.error === REGENERATE.notOnThisDevice || made.error === REGENERATE.notTheBackupsCode);
  const older = keyMayBeFromPassword(user);
  if (!made.ok && !(codeElsewhere && older)) return refuse(made.error);

  const replaced = older && await replaceDataKey(userId, password, made.ok ? made.recoveryCode : null);
  if (!made.ok && !replaced) return refuse(SAYS.notReplaced);
  const { deviceUnlockAccount } = await import("./deviceUnlock");
  const fingerprintOff = replaced && deviceUnlockAccount()?.userId === userId;
  if (replaced) forgetDeviceUnlockFor(user.email);
  const dek = getActiveDek();
  if (dek) await keepBackupKeys(userId, dek, user.email, { password, ...(made.ok ? { recoveryCode: made.recoveryCode } : {}) });
  return { ok: true, replaced, fingerprintOff, ...(made.ok ? { recoveryCode: made.recoveryCode, ...(made.note ? { note: made.note } : {}) } : {}) };
}

/**
 * Handles recoverAccount's "no local account for this email" case — the
 * recovery-code counterpart to signInFromSync. A brand-new device has no
 * local envelope to unwrap with the recovery code, so instead this proves
 * ownership straight to the server: derives the token for the *old*
 * recovery code and calls /relink, which was already built to rotate sync
 * credentials after a password reset but had never been reachable from a
 * device with zero local state. That registers a fresh sync token (from
 * newPassword) and a fresh recovery token in one step, without ever
 * checking the old password/token — sidesteps entirely whatever caused a
 * password-based sign-in to disagree with the server. Once relinked, pulls
 * the account's data the same way signInFromSync does and provisions a
 * local account for this device around it.
 *
 * `existingId`, when given, means the caller already has a LOCAL record
 * for this email whose own envelope just failed to unwrap with the typed
 * code (see recoverAccount below — a signInFromSync-joined or otherwise
 * mismatched device, 2.2.12). In that case this replaces that record in
 * place instead of appending a second one for the same email.
 */
/**
 * Sessions 27-28 (owner): before this device's record and its key envelopes are
 * replaced (starting from the backup, or account recovery), both are kept byte
 * for byte under the kept-copy keys, still openable with the password they were
 * locked with (Erase all data and Delete account remove kept copies). Returns
 * the record's kept key, or null when there's no record. Throws when storage
 * refuses, having removed anything half-written, so the caller replaces nothing.
 */
async function keepRecordAndLocks(user: StoredUser): Promise<string | null> {
  const { UNREADABLE_PREFIX } = await import("./localData");
  const raw = localStorage.getItem(`essa_data_${user.id}`);
  if (raw === null) return null;
  const keep = `${UNREADABLE_PREFIX}${user.id}_${new Date().toISOString()}`;
  try {
    localStorage.setItem(keep, raw);
    localStorage.setItem(`${keep}_envelopes`, JSON.stringify({ wrappedDekPassword: user.wrappedDekPassword, wrappedDekRecovery: user.wrappedDekRecovery, ...(user.nextDataKey ? { nextDataKey: user.nextDataKey } : {}) }));
  } catch (err) {
    dropKeptCopy(keep);
    throw err;
  }
  return keep;
}

/** A copy kept for a replacement that didn't happen, removed again. */
function dropKeptCopy(key: string | null): void {
  if (!key) return;
  try { localStorage.removeItem(key); localStorage.removeItem(`${key}_envelopes`); } catch { /* nothing more to undo */ }
}

async function recoverFromSync(
  email: string, recoveryCode: string, newPassword: string, existingId?: string,
): Promise<{ ok: true; session: Session; newRecoveryCode: string } | { ok: false; error: string }> {
  if (newPassword.length < 10) return { ok: false, error: later("Password must be at least 10 characters.") };
  // Session 28, item 2 (owner): a device that recovery replaces keeps its record
  // and locks first, before the server is touched. A recovery that then stops
  // without replacing anything removes that copy again.
  let kept: string | null = null;
  const existingUser = existingId ? getUsers().find((u) => u.id === existingId) : undefined;
  if (existingUser) {
    try { kept = await keepRecordAndLocks(existingUser); }
    catch (err) {
      const { saveFailureKind, SAVE_FAILURE_REASON } = await import("./localData");
      return { ok: false, error: resetFailed({ error: SAVE_FAILURE_REASON[saveFailureKind(err)] }) };
    }
  }
  const normalizedEmail = email.toLowerCase().trim();
  const { createEnvelopes, activateSessionKey, initSyncToken, deriveRecoveryToken } = await import("./crypto");
  const { relinkSync, pullFromServer } = await import("./syncService");

  const oldRecoveryToken = await deriveRecoveryToken(recoveryCode, normalizedEmail);

  if (!existingId && !crypto.randomUUID) return { ok: false, error: later("This browser doesn't support the security features ESSA needs. Please use an up-to-date browser over HTTPS.") };
  const id = existingId ?? crypto.randomUUID();
  const [{ wrappedPassword, wrappedRecovery, recoveryCode: newRecoveryCode, dek }, pwHash, newToken] = await Promise.all([
    createEnvelopes(newPassword, id),
    hashPassword(newPassword),
    initSyncToken(newPassword, normalizedEmail),
  ]);
  const newRecoveryToken = await deriveRecoveryToken(newRecoveryCode, normalizedEmail);

  const relinked = await relinkSync(normalizedEmail, newToken, newRecoveryToken, oldRecoveryToken,
    (copy) => newWraps(copy, normalizedEmail, null, { password: newPassword, recoveryCode: newRecoveryCode }, { recoveryCode }));
  if (!relinked.ok) {
    dropKeptCopy(kept);
    if (relinked.uncertain) return { ok: false, error: RESET_UNCERTAIN };
    // DD-14: with no copy on the server, nothing proves this code, and there is nothing to pull or replace.
    if (relinked.noCopy || relinked.error?.includes("verify ownership")) {
      return { ok: false, error: later("No account found with this email, or that recovery code doesn't match it.") };
    }
    return { ok: false, error: resetFailed(relinked) };
  }

  const pulled = await pullFromServer(normalizedEmail, { unlock: { password: newPassword } });
  if (!pulled.ok) {
    dropKeptCopy(kept);
    return { ok: false, error: t("Your password was reset, but retrieving your data failed ({reason}). Try signing in now — the new password should work.", { reason: said(pulled.error) }) };
  }

  const name = pulled.data.userName || normalizedEmail.split("@")[0];
  const users = getUsers();
  const existing = existingId ? users.find((u) => u.id === existingId) : undefined;
  const record: StoredUser = {
    id,
    email:     normalizedEmail,
    name,
    pwHash,
    // Preserve this device's own history when replacing an existing
    // record rather than resetting it — only a genuinely new entry gets a
    // fresh createdAt/isAdmin-by-arrival-order.
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    isAdmin:   existing?.isAdmin ?? users.length === 0,
    wrappedDekPassword: wrappedPassword,
    wrappedDekRecovery: wrappedRecovery,
    recoveryTokenEnc: await sealWithDek(dek, newRecoveryToken),
    ...(existing ? { dataKeyId: crypto.randomUUID() } : {}),
  };
  // 2.4.37: `existingId` means a local record for this email already exists
  // on this device (its own envelope just failed to unwrap with the typed
  // code) -- a KNOWN userId, so the precise check applies, same as
  // handlePull's. Without `existingId`, same coarse case as
  // signInFromSync's own guard just above.
  const { confirmOverwriteIfNeeded } = await import("./syncService");
  if (!(await confirmOverwriteIfNeeded(existingId, "your account on the server"))) {
    dropKeptCopy(kept);
    return { ok: false, error: CANCELLED };
  }

  putUsers(existing ? users.map((u) => (u.id === existingId ? record : u)) : [...users, record]);

  const session: Session = { userId: id, email: normalizedEmail, name };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  clearSyncRefused(session.userId); // SEC-07 amended (session 26): the server accepted this sign-in or recovery
  activateSessionKey(dek, { userId: id, keyId: record.dataKeyId });
  if (existingId) forgetBackupKeys(id); // sealed under the replaced data key
  await keepBackupKeys(id, dek, normalizedEmail, { password: newPassword, recoveryCode: newRecoveryCode }, pulled.opened);

  const { saveData, forgetTabView } = await import("./localData");
  if (existingId) forgetTabView(id); // kept above, and locked with the key before
  await saveData({ ...pulled.data, userName: name }, id);
  // Plan H 5b: stored, so this is the last sync the next merge compares against.
  await (await import("./syncSeen")).saveSeen(id, pulled.data);
  // DI-16: and its time, for this account (the pull ran before the account existed here).
  // Session 11, item 5 (owner): storage refusing the time doesn't undo the sign-in: the
  // data is stored, nothing throws, and the time simply isn't recorded (the next push merges).
  (await import("./syncService")).recordRestoreStored(id, pulled.syncedAt);
  // Session 7: a joining device takes the copy's clash records as already shown.
  await (await import("./clashNotice")).takeUnseenClashes(id, pulled.data, undefined, { firstSync: true });

  if (relinked.rewrapped) codeToConfirm = { email: normalizedEmail, token: newRecoveryToken };
  return { ok: true, session, newRecoveryCode };
}

/**
 * Resets the password using a recovery code, without losing access to
 * already-encrypted data (the DEK itself never changes, only how it's
 * wrapped). Issues a new recovery code — the old one stops working.
 *
 * The relink proof (oldRecoveryToken) is derived FRESH from the recovery
 * code just typed in, not read from a locally-cached copy
 * (recoveryTokenForSync) — identical result whenever the cache would have
 * been right (both are the same deterministic derivation), but no longer
 * DEPENDS on that cache existing at all. Two real device shapes never set
 * it: a device that joined via signInFromSync (mints its own local-only
 * recovery code — see recoverFromSync's doc comment and 2.2.12), and a
 * legacy account migrating on sign-in (migrateLegacyEnvelope). Previously
 * recovery on those devices either silently skipped the server-side
 * rotation (2.2.11) or failed outright even with the correct code
 * (2.2.12) — see docs/AUDIT_2026-08.md, Amendment 3, for the live-tested
 * detail behind both.
 *
 * relinkSync is required and awaited, not fire-and-forget: a reset that
 * silently leaves the server trusting the OLD token indefinitely was
 * exactly the bug this replaces. If this device's own envelope doesn't
 * unwrap with the typed code, that doesn't mean the code is wrong — the
 * server, not this device's local state, is the real authority — so this
 * falls through to the same server-verified path recoverFromSync already
 * uses for a brand-new device, just replacing this device's mismatched
 * local record instead of appending a duplicate one.
 */
export async function recoverAccount(
  email: string, recoveryCode: string, newPassword: string,
): Promise<{ ok: true; session: Session; newRecoveryCode: string } | { ok: false; error: string }> {
  forgetDeviceUnlockFor(email); // app plan item 3: the password changes, so the phone's saved backup token is stale
  if (newPassword.length < 10) return { ok: false, error: later("Password must be at least 10 characters.") };
  const user = getUsers().find((u) => u.email === email.toLowerCase().trim());
  if (!user) {
    const recovered = await recoverFromSync(email, recoveryCode, newPassword);
    return recovered.ok ? recovered : { ok: false, error: noAccountText(recovered.error) };
  }
  if (!user.wrappedDekRecovery) {
    return { ok: false, error: later("Recovery isn't set up for this account yet. It needs one successful sign-in first.") };
  }

  const { unwrapWithRecoveryCode, rewrapEnvelopes, activateSessionKey, initSyncToken, deriveRecoveryToken } = await import("./crypto");
  const held = await unwrapWithRecoveryCode(recoveryCode, user.id, user.wrappedDekRecovery);

  if (!held) {
    const fallback = await recoverFromSync(email, recoveryCode, newPassword, user.id);
    if (!fallback.ok && fallback.error.includes("recovery code doesn't match")) {
      // Reword for this branch specifically: unlike recoverFromSync's usual
      // caller (a genuinely unknown email), there IS a local account here —
      // the code itself was simply wrong, which is what the user needs to hear.
      return { ok: false, error: later("Invalid recovery code.") };
    }
    return fallback;
  }

  const { dek, user: row } = await settledKey(user, held);

  // All independent (only need dek/newPassword/email) — run concurrently.
  const [{ wrappedPassword, wrappedRecovery, recoveryCode: newRecoveryCode }, newPwHash, newToken] = await Promise.all([
    rewrapEnvelopes(dek, newPassword, user.id),
    hashPassword(newPassword),
    initSyncToken(newPassword, user.email),
  ]);
  const oldRecoveryToken = await deriveRecoveryToken(recoveryCode, user.email);
  const newRecoveryTokenForSync = await deriveRecoveryToken(newRecoveryCode, user.email);

  const { relinkSync } = await import("./syncService");
  const relinked = await relinkSync(user.email, newToken, newRecoveryTokenForSync, oldRecoveryToken,
    (copy) => newWraps(copy, user.email, { userId: user.id, dek }, { password: newPassword, recoveryCode: newRecoveryCode }, { recoveryCode }));
  // DD-14: the code opened this device's own key; with no copy on the server there is nothing there to move.
  if (!relinked.ok && !relinked.noCopy) {
    if (relinked.uncertain) return { ok: false, error: RESET_UNCERTAIN };
    if (relinked.error?.includes("verify ownership")) {
      return { ok: false, error: later("Invalid recovery code.") };
    }
    return { ok: false, error: resetFailed(relinked) };
  }

  const recoveryTokenEnc = await sealWithDek(dek, newRecoveryTokenForSync);
  await lockTheRest(user.id, held, dek);
  if (!changeRow(user, (u) => withoutLegacyToken({ ...(user.nextDataKey ? row : u), pwHash: newPwHash, wrappedDekPassword: wrappedPassword, wrappedDekRecovery: wrappedRecovery, recoveryTokenEnc, codeToSave: undefined }))) {
    return { ok: false, error: RESET_BESIDE_ANOTHER_TAB };
  }

  const session: Session = { userId: user.id, email: user.email, name: user.name };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  clearSyncRefused(session.userId); // SEC-07 amended (session 26): the server accepted this sign-in or recovery
  activateSessionKey(dek, { userId: user.id, keyId: row.dataKeyId });
  await keepBackupKeys(user.id, dek, user.email, { password: newPassword, recoveryCode: newRecoveryCode }, relinked.rewrapped);
  if (relinked.rewrapped) codeToConfirm = { email: user.email, token: newRecoveryTokenForSync };
  if (keyMayBeFromPassword(row)) await replaceDataKey(user.id, newPassword, newRecoveryCode);
  return { ok: true, session, newRecoveryCode };
}

export function getSession(): Session | null {
  if (typeof window === "undefined") return null;
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null"); }
  catch { return null; }
}

/**
 * True only when there's BOTH a persisted session (localStorage) AND a live
 * encryption key for it (sessionStorage) — the two live in different
 * storages with different lifetimes on purpose (session persists across
 * restarts; the key is scoped to the current browser session for security).
 * That gap used to let pages treat "session exists" as "safe to load/save
 * data," which could silently corrupt real encrypted data after a browser
 * restart or in a fresh tab. Callers that touch loadData/saveData should
 * gate on this, not on getSession() alone.
 */
export function hasValidSession(): boolean {
  return getSession() !== null && hasActiveKey();
}

/**
 * App plan item 3: brings back a session whose data key and backup token the phone kept behind its biometric lock
 * (lib/deviceUnlock.ts). Only for an account still on this device; false otherwise, with nothing changed.
 */
export function restoreUnlockedSession(saved: { userId: string; email: string; dek: string; syncToken: string; keyId?: string }): boolean {
  const user = getUsers().find((u) => u.id === saved.userId && u.email === saved.email);
  // A key that has been replaced since it was saved, or is being replaced: the password opens the account.
  if (!user || user.nextDataKey || (dataKeyIdOf(user.id) ?? "") !== (saved.keyId ?? "")) return false;
  let dek: Uint8Array;
  try { dek = unb64(saved.dek); } catch { return false; }
  if (dek.length !== 32) return false;
  const session: Session = { userId: user.id, email: user.email, name: user.name };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  activateSessionKey(dek, { userId: user.id, keyId: saved.keyId });
  restoreSyncToken(saved.syncToken);
  return true;
}

export function signOut(): void {
  localStorage.removeItem(SESSION_KEY);
  // TEST-01 / FB-1b: cleared before this returns. They used to be cleared in
  // a dynamic import's .then(), a later microtask -- and the data key is what
  // opens the stored recovery token, so it mustn't outlive the sign-out.
  try {
    clearEncryptionKey();
    clearSyncToken();
  } catch { /* storage unavailable: nothing there to clear */ }
}

/**
 * The current recovery-derived token for this email, for a push to register
 * server-side (see syncService.ts). Readable only in an unlocked session that
 * belongs to this account: otherwise undefined, by design (SEC-01). A device
 * still holding the pre-FB-1b plaintext migrates it here, and gets the token
 * back whether or not the migration succeeds -- it's never lost.
 */
export async function getRecoveryTokenForSync(email: string): Promise<string | undefined> {
  const user = getUsers().find((u) => u.email === email.toLowerCase().trim());
  const dek = getActiveDek();
  // The active key must be THIS account's: a device can hold several local
  // accounts, and another's key must never seal or open this one's token.
  if (!user || !dek || getSession()?.userId !== user.id) return undefined;
  if (user.recoveryTokenForSync) {
    const legacy = user.recoveryTokenForSync;
    await migrateLegacyRecoveryToken(user.id, dek);
    return legacy;
  }
  if (!user.recoveryTokenEnc) return undefined;
  return (await openWithDek(dek, user.recoveryTokenEnc)) ?? undefined;
}

export function updateProfile(userId: string, name: string): void {
  putUsers(getUsers().map((u) => u.id === userId ? { ...u, name } : u));
  const s = getSession();
  if (s?.userId === userId) localStorage.setItem(SESSION_KEY, JSON.stringify({ ...s, name }));
}

// 2.2.18: used to be fire-and-forget -- a server-cleanup failure (offline,
// server down) was never surfaced anywhere, so the user saw "account
// deleted" succeed locally with no way to know a copy might still be
// sitting on the server. Local deletion above is still what actually
// matters and is NOT gated on this -- it's already done, synchronously,
// by the time the (bounded-timeout, via deleteFromServer's own
// AbortSignal.timeout) server call even starts. This only reports whether
// that server half also succeeded, so the caller can tell the user rather
// than silently losing that information.
export async function deleteAccount(userId: string): Promise<{ serverCleanupOk: boolean; everSynced: boolean }> {
  // Read before anything is removed: the account's own sync time is written only after a successful exchange with
  // the server (syncService's recordSyncTime), so it says whether this device ever put a copy there. Profile warns
  // about a server copy only then (docs/plans/delete-clears-key.md).
  const everSynced = localStorage.getItem(`essa_last_sync_${userId}`) !== null;
  try {
    return { ...(await deleteAccountLocallyThenServer(userId)), everSynced };
  } finally {
    // As signOut does. After the server delete, which needs the token; whatever it returned or threw.
    try {
      clearEncryptionKey();
      clearSyncToken();
    } catch { /* storage unavailable: nothing there to clear */ }
  }
}

async function deleteAccountLocallyThenServer(userId: string): Promise<{ serverCleanupOk: boolean }> {
  const user = getUsers().find((u) => u.id === userId);
  // App plan item 3: and the phone's saved key for it.
  if (user) forgetDeviceUnlockFor(user.email);
  putUsers(getUsers().filter((u) => u.id !== userId));
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(`essa_data_${userId}`);
  // Session 52: and the entry form's remembered currency, method and card (InputPanel's rememberEntry).
  localStorage.removeItem(`essa_entry_last_${userId}`);
  // Session 23, item 4: and any copy kept of a record that couldn't be opened (localData's keepUnreadableRecord);
  // the privacy page says Delete account removes your financial data from your browser.
  (await import("./localData")).removeUnreadableCopies(userId);
  forgetUnreadAccounts();
  // Plan H 5b: this device's sync fingerprints (lib/syncSeen.ts) go with it.
  localStorage.removeItem(`essa_seen_${userId}`);
  // Plan H 5d: and its memory of the clash notices it has shown (lib/clashNotice.ts).
  localStorage.removeItem(`essa_clashes_shown_${userId}`);
  // DI-16: and its own sync time.
  localStorage.removeItem(`essa_last_sync_${userId}`);
  // D3: and the export reminder's two times (lib/exportReminder.ts).
  localStorage.removeItem(`essa_last_export_${userId}`);
  localStorage.removeItem(`essa_export_clock_${userId}`);
  // App plan item 4: and the phone's reminders, with their switch.
  localStorage.removeItem(`essa_phone_reminders_${userId}`);
  await clearPhoneReminders();
  // App plan item 8: and its flag for the app's first-open note (components/AppFirstOpenNote.tsx).
  localStorage.removeItem(`essa_app_intro_seen_${userId}`);
  // And when Home's note on the data key was put off (components/StrongerKeyNote.tsx).
  localStorage.removeItem(`essa_stronger_key_later_${userId}`);
  // And the one-time auto-pull mark (syncService), the stopped-backup mark (syncRefused) and the phone's declined
  // fingerprint-unlock offer (deviceUnlock).
  localStorage.removeItem(`essa_auto_pull_done_${userId}`);
  localStorage.removeItem(`essa_sync_refused_${userId}`);
  localStorage.removeItem(`essa_password_changed_${userId}`);
  localStorage.removeItem(`essa_backup_sealed_${userId}`);
  localStorage.removeItem(`essa_backup_damaged_${userId}`);
  localStorage.removeItem(`essa_device_unlock_declined_${userId}`);
  localStorage.removeItem(`essa_email_ok_${userId}`); // lib/emailCode.ts
  // Encrypted server backup: and the backup keys this device kept (lib/backupKey.ts).
  forgetBackupKeys(userId);
  // App plan item 5: and the copy in the app's own storage, before this resolves (lib/appStorage.ts).
  await appStorageSettled();
  // App plan item 6: and any file the share sheet was given, left in the app's cache.
  await clearSharedFiles();

  if (!user) return { serverCleanupOk: true }; // nothing local to have synced in the first place
  try {
    const { getSyncToken } = await import("./crypto");
    const token = getSyncToken();
    if (!token) return { serverCleanupOk: true }; // no credential here to ask the server with
    const { deleteFromServer } = await import("./syncService");
    const result = await deleteFromServer(user.email, token);
    return { serverCleanupOk: result.ok };
  } catch {
    return { serverCleanupOk: false };
  }
}

export function isAdmin(userId: string): boolean {
  return getUsers().find((u) => u.id === userId)?.isAdmin === true;
}

export function listUsers(): Pick<StoredUser, "id" | "email" | "name" | "createdAt" | "isAdmin">[] {
  return getUsers().map(({ id, email, name, createdAt, isAdmin }) => ({ id, email, name, createdAt, isAdmin }));
}

/** Promote an existing account (first-run migration for accounts created before isAdmin existed). */
export function ensureFirstUserIsAdmin(): void {
  const users = getUsers();
  if (users.length > 0 && !users.some((u) => u.isAdmin)) {
    putUsers(users.map((u, i) => i === 0 ? { ...u, isAdmin: true } : u));
  }
}
