"use client";

import { clientBuild } from "./clientBuild";
import { apiUrl } from "./appTarget";
import type { LocalFinancials, StoredTransaction, SettingKey } from "./localData";
import { canReadCopy, isEmptyFinancials, isFromNewerVersion, migrateIfOlder, schemaVersionOf, CURRENT_SCHEMA_VERSION, BUDGET_RULES, DELETED_COLLECTIONS, fmtDate } from "./localData";
import { mergeFinancials, stableStringify, unknownFieldsOf, MERGED_FIELDS, RULE_FIELDS, type MergeFinancialsResult, type MergeClash } from "./syncMerge";
import { closeLabelLong, dayLabel } from "./period";
import { getSyncToken, strongTokenFor, strongTokenNow } from "./crypto";
import { isSealedCopy, isBrokenSealedCopy, sealCopy, openSealedCopy, sealedCopyDamaged, adoptBackupKey, backupKeyForUpload, dropOutdatedCode, keepsBackupKeys, type BackupUnlock, type BackupWraps, type SealedCopy } from "./backupKey";
import { markBackupSealedElsewhere, SEALED_ELSEWHERE_MESSAGE } from "./syncRefused";
import { BACKUP_NOT_READ, clearBackupDamaged, isBackupDamaged, markBackupDamaged } from "./damagedBackup";
import { newestChangeIn } from "./fileDate";
import { keysHere, sealAheadForServer, sealedAheadFor } from "./sealedAhead";
import { getRecoveryTokenForSync, getSession } from "./auth";
import { emailTicketFor, noteEmailConfirmed } from "./emailCode";
import { EMAIL_CODE } from "./emailCodeMessages";
import { canSendWhenLeaving } from "./leavingUpload";
import { loadSeen, saveSeen } from "./syncSeen";
import { FIRST_PUSH_BASE, lastSyncKey } from "./syncBase";
import { CLOSED_EDIT_SENTENCE, type ClosedEdit } from "./closedEditNotice";
import { RESET_ELSEWHERE_SENTENCE, type ResetElsewhere } from "./resetNotice";
import { noticeMoney } from "./noticeMoney";
import { correctionSentence } from "./correctionNotice";
import { inCurrency, lira } from "./figures";
import { later, said, t, tn } from "./words";
import { dayOfMonth, listed, oneOf } from "./phrases";
import { dayAndTime } from "./figures";
import { serverSays } from "./serverMessages";

/** Plan H 5b: after a successful push the server holds what this device holds (see saveSeen). */
async function recordServerCopy(serverCopy: LocalFinancials): Promise<void> {
  const userId = getSession()?.userId;
  if (userId) await saveSeen(userId, serverCopy);
}
/** This device's record of the server's copy at its last sync, or null (the first merge after the update: today's merge). */
async function lastSeen() {
  const userId = getSession()?.userId;
  return userId ? loadSeen(userId) : null;
}

// Relative paths — proxied to the real API server by the next.config.js
// rewrite (server-side), so this works unchanged whether the client and
// API are both local or deployed to separate origins (e.g. Vercel + Railway).
// DI-16 (session 8): one sync time per account. It was one browser-wide
// value, so after one account synced, another's push carried that account's
// time as its base and could overwrite its own server copy without the
// conflict merge. Session 9 (owner): the old value goes to no account; an
// account with no time of its own sends FIRST_PUSH_BASE, so its first push
// always meets the conflict merge (when a server copy exists).
const LEGACY_LAST_SYNC_KEY = "essa_last_sync";
export { FIRST_PUSH_BASE };
/** The signed-in account, if the address being synced is its own; else null (nothing is recorded or read for it). */
function syncingUserId(email: string): string | null {
  const s = getSession();
  return s && s.email.toLowerCase() === email.toLowerCase().trim() ? s.userId : null;
}
/** Records the sync time for one account (sign-in and recovery call it once the account exists here). */
export function recordSyncTime(userId: string, syncedAt: string): void {
  localStorage.setItem(lastSyncKey(userId), syncedAt);
}
// Generous relative to the admin health check's 4s — a push can carry up to
// a ~2MB data blob, not just a bare ping, so it needs real headroom before
// being treated as hung rather than just slow.
const SYNC_TIMEOUT_MS = 15_000;

/**
 * TODO 137 (owner, 2026-12-09, D3): the most body a `keepalive` upload carries, in bytes. The Fetch standard lets all
 * `keepalive` requests in flight together carry 64 KiB (65,536 bytes); this leaves room for an error report.
 */
export const KEEPALIVE_MAX_BYTES = 60_000;
let keepaliveBytesInFlight = 0; // this app's own keepalive uploads not yet answered

/**
 * TODO 137 (D3): an upload goes as `keepalive`, which a closing page doesn't cut off, when its body fits beside this
 * app's own others still in flight. One the browser refuses at once (another request holds the room) is sent again,
 * once, as an ordinary request; one that got no answer in time isn't. The request starts before this returns.
 */
function sendPush(body: string): Promise<Response> {
  const init = (): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(SYNC_TIMEOUT_MS) });
  const size = new TextEncoder().encode(body).length;
  if (keepaliveBytesInFlight + size > KEEPALIVE_MAX_BYTES) return fetch(apiUrl("/api/sync/push"), init());
  keepaliveBytesInFlight += size;
  const sent = fetch(apiUrl("/api/sync/push"), { ...init(), keepalive: true });
  const giveBack = () => { keepaliveBytesInFlight -= size; };
  sent.then(giveBack, giveBack);
  return sent.catch((err: unknown) => {
    if (err instanceof TypeError) return fetch(apiUrl("/api/sync/push"), init());
    throw err;
  });
}

export interface SyncResult {
  ok: boolean;
  syncedAt?: string;
  error?: string;
  // Set true only for 2.4.38's specific "server has moved on since your
  // last sync" rejection -- distinct from a transient/offline failure so
  // callers (autoSync) can show something other than "offline" for a
  // failure that retrying won't fix.
  conflict?: boolean;
  // COPY-11's backstop: the user was asked before an empty account replaced a
  // backup that has data, and kept the backup. Not a failure, so no
  // "Offline" or "Couldn't reach backup".
  declined?: boolean;
  // Travel slice 0 (owner, session 14): this device holds a copy written by
  // newer code, so it doesn't upload it. Not a failure: the caller stops
  // syncing and shows NEWER_BACKUP_MESSAGE (owner-approved, session 15).
  newerVersion?: boolean;
  // TODO 154 (owner, 2026-12-07): the server refused this upload because this app's build is older than its minimum
  // (MIN_CLIENT_BUILT_AT). Not a failure a retry fixes: the caller stops syncing and shows OUTDATED_BUILD_MESSAGE.
  // (Older than the stored copy, the schema floor, comes back as newerVersion: the same stop, NEWER_BACKUP_MESSAGE.)
  outdatedBuild?: boolean;
  // Session 8 (merged session 9): the server took the push, but this device couldn't
  // record its time (storage). A success; the caller says storage is the
  // problem. Unrecorded, the next push meets a conflict and merges again,
  // finding nothing new.
  notRecorded?: boolean;
  // ERR-03 (session 22; approved and merged in session 23, b173718): past the server's size cap. Retrying can't help.
  tooLarge?: boolean;
  // ERR-05 (session 22; approved and merged in session 23, b173718): the request never reached the server, or got no answer in time.
  unreachable?: boolean;
  // TODO 142 (plan B): no answer in time, as against refused outright. Always `unreachable` too.
  timedOut?: boolean;
  // Session 23, item 6 (approved and merged in session 24, 070f457): the status of a reply without the API's own error.
  serverStatus?: number;
  // SEC-07 amended (session 26, item 2; merged in session 28): refused for its credentials (the server's
  // code "credentials_refused"): the caller stops automatic sync until a sign-in.
  credentialsRefused?: boolean;
  // TODO 137 (D2's guard): the upload sent as the page went away found no copy on the server and created none. If the
  // page is still here, the caller's ordinary upload creates it, with the recovery code.
  // DD-14: a relink found no copy on the server for the address; nothing was written.
  noCopy?: boolean;
  // TODO 137 (A): not sent as the page went away (an empty copy, whose check asks the server); it goes the ordinary way.
  notSent?: boolean;
  // docs/plans/damaged-backup-kept.md: the server's copy can't be read, so nothing was sent over it. The caller says so
  // (BACKUP_DAMAGED_STOP); a retry can't fix it.
  unreadable?: true;
  // docs/plans/email-code.md: a new backup needs the address confirmed first, and this device has no ticket that says so.
  // The caller asks for the code; retrying alone can't help.
  emailNotConfirmed?: true;
}

// ── Encrypted server backup (owner, 23 Dec 2026: "Build it"; docs/plans/encrypted-backup.md) ──────────────────
export { SEALED_ELSEWHERE_MESSAGE, sealAheadForServer };
/** A sign-in that reached the copy but couldn't open it (a draft). */
export const CANNOT_OPEN_COPY = later("Your backup is encrypted, and this password or recovery code doesn't open it.");
export { BACKUP_NOT_READ };
/** This device couldn't encrypt the copy (storage or the browser's encryption refused); nothing was sent (a draft). */
export const SEAL_FAILED = later("This device couldn't encrypt your backup, so nothing was sent. Try again in a minute.");

/**
 * The body's `data`: the copy sealed when this device has a backup key, else as before. `sendCode` is false for a sealed
 * copy this device's own recovery code doesn't open: that code must not be registered for it.
 */
async function uploadBody(email: string, data: LocalFinancials): Promise<{ body: LocalFinancials | SealedCopy; sendCode: boolean }> {
  const here = keysHere(email);
  const k = here ? await backupKeyForUpload(here.userId, here.dek) : null;
  return k ? { body: await sealCopy(data, k.bk, k.wraps), sendCode: k.hasCode } : { body: data, sendCode: true };
}

/**
 * A downloaded copy opened, when it's sealed. A key found here is kept for this account. Null when nothing here opens it;
 * "damaged" when that's the copy's fault.
 */
async function openDownloaded(
  email: string, raw: unknown, unlock?: BackupUnlock,
): Promise<{ data: LocalFinancials; opened?: { bk: Uint8Array; wraps: BackupWraps } } | "damaged" | null> {
  if (isBrokenSealedCopy(raw)) return "damaged";
  if (!isSealedCopy(raw)) return { data: raw as LocalFinancials };
  const here = keysHere(email);
  const opened = await openSealedCopy(raw, email, here, unlock);
  if (!opened) return (await sealedCopyDamaged(raw, email, here, unlock)) ? "damaged" : null;
  if (here) {
    try { await adoptBackupKey(here.userId, here.dek, opened.bk, opened.wraps); } catch { /* opened; kept next time */ }
  }
  return { data: opened.data, opened: { bk: opened.bk, wraps: opened.wraps } };
}

/** COPY-11, owner-approved wording (session 3): the ask before an empty account replaces a backup that has data. */
export const EMPTY_OVERWRITE_ASK = later("Your backup on our server has data, but this device has none. Replace the backup with this empty copy? Cancel keeps the backup as it is.");
/** COPY-11, owner-approved wording (session 3): what Profile says when that ask was declined. */
/** Travel slice 0 (owner-approved, session 15): this device met a backup, or holds a copy, written by newer code, and has stopped syncing. */
export const NEWER_BACKUP_MESSAGE = later("Your backup was saved by a newer version of ESSA, so this device has stopped syncing. Reload ESSA to update it. Until then, changes stay on this device.");
/** TODO 154 (owner-approved, 2026-12-07, Q2): the server's build floor refused this app; it stops syncing until reloaded. */
export const OUTDATED_BUILD_MESSAGE = later("This version of ESSA is out of date, so this device has stopped syncing. Reload ESSA to update it. Until then, changes stay on this device.");

/** ERR-05 (session 22; approved and merged in session 23, b173718): a request that never reached the server, or got no answer in time. It
 * said "Could not reach server. Is it running?". The server can take a while to start after a quiet spell. */
export const UNREACHABLE = later("Couldn't reach the server. If you're online, it may be starting up: try again in a minute.");
/** ERR-05 (session 22; approved and merged in session 23, b173718): an answer without the API's own error (a proxy or platform page). It said "Sync failed (HTTP 504)." */
export const serverTrouble = (status: number) => t("The server had a problem (error {status}). Try again in a minute.", { status });
/** ERR-03 (session 22; approved and merged in session 23, b173718): past the server's 2 MB cap, every backup fails. It said only "Validation failed". */
export const BACKUP_TOO_LARGE = later("This backup wasn't saved: your data is larger than the 2 MB the server can hold. Export a copy to keep one safe.");
/** ERR-03: the server's own reason for that refusal (server/src/routes/sync.ts, pushSchema). */
const isSizeRefusal = (status: number, json: { [key: string]: unknown } | null) =>
  status === 422 && Array.isArray(json?.issues) && json.issues.some((i) => typeof (i as { message?: unknown })?.message === "string" && /byte limit/.test((i as { message: string }).message));

/** TODO 153 (owner, 2026-12-09, F1): the stale refusal, pointing to Merge. It said the server's words, which told people to
 * pull, and Pull replaces this device's copy. The app's own words whatever the server sends; the server sends the
 * same (server/src/routes/sync.ts, STALE_PUSH_SENTENCE) for older apps. */
export const STALE_PUSH_MESSAGE = later("Your backup has changed since this device last synced. Use Merge to combine the two.");

export const EMPTY_PUSH_DECLINED = later("Not uploaded: your backup on the server has data and this device has none, so the backup was kept.");

/**
 * COPY-11's backstop (owner, 2026-10-07): may an EMPTY account replace the
 * server copy? Reads the copy without recording a sync; asks only when it
 * has data. No copy, an empty one, or a read that fails (the push would
 * fail the same way) is no reason to ask.
 */
/**
 * Session 39 (owner): a copy carrying any deletion record isn't empty to the
 * backstop below. It shows this device had data and removed it (its last
 * record deleted), so its deletions upload without the ask. A stale push is
 * still refused by the server and merged, so nothing another device added is
 * lost. isEmptyFinancials itself is unchanged for its other callers.
 */
function holdsDeletions(data: LocalFinancials): boolean {
  return DELETED_COLLECTIONS.some((c) => (data.deletedKeys?.[c] ?? []).length > 0);
}

async function emptyOverwriteAllowed(email: string): Promise<boolean> {
  const pulled = await pullFromServer(email);
  // Travel slice 0: a backup from newer code is never written over by this code.
  if (pulled.ok && isFromNewerVersion(pulled.data)) return false;
  if (!pulled.ok || isEmptyFinancials(pulled.data)) return true;
  return confirm(said(EMPTY_OVERWRITE_ASK));
}

/**
 * Guards every pull-then-overwrite path (2.4.37): handlePull, signInFromSync,
 * recoverFromSync. Originally scoped to handlePull alone on the reasoning
 * that the other two only run when there's no local account for this email,
 * so there's nothing local to protect -- wrong: `essa_users_v1` can go
 * missing (a private window, a cleared browser, a session hiccup) while the
 * device still holds real data under an id that record no longer points to,
 * and the guard needs to fire on THAT condition, not on which function is
 * about to overwrite. Confirmed live: this exact gap let a routine
 * `signInFromSync` silently revert a real debt payment and ~12 transactions
 * (2.4.33).
 *
 * Two sub-checks because the condition doesn't map onto every call site the
 * same way -- see hasRealLocalData/hasAnyLocalData's own comments.
 *
 * `file`: what an import is about to restore, for its own date in the question.
 */
export async function confirmOverwriteIfNeeded(userId: string | undefined, sourceLabel: string, file?: unknown): Promise<boolean> {
  const hasData = userId ? await hasRealLocalData(userId) : hasAnyLocalData();
  if (!hasData) return true; // nothing to lose -- proceed silently, no friction for the common new-device case
  return confirm(file === undefined ? overwriteWarningMessage(sourceLabel) : fileWarningMessage(sourceLabel, file));
}

/**
 * Coarse check for signInFromSync/recoverFromSync's no-known-local-userId
 * case -- there's no specific account id yet to run hasRealLocalData
 * against, since one hasn't been chosen/created. Does this browser hold
 * ANY account's local data at all, regardless of whose. Less precise than
 * hasRealLocalData (a legitimate multi-account device -- this app allows
 * several local accounts per browser, see auth.ts's isAdmin/listUsers --
 * occasionally gets an unnecessary prompt), but silent, irreversible data
 * loss is the worse failure mode, so a false-positive prompt is the correct
 * tradeoff here.
 */
export function hasAnyLocalData(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Object.keys(localStorage).some((k) => k.startsWith("essa_data_"));
  } catch {
    return false;
  }
}

/** Precise check for handlePull, and recoverFromSync's `existingId` branch: does this SPECIFIC local account currently hold real data a pull-driven overwrite would destroy. */
export async function hasRealLocalData(userId: string): Promise<boolean> {
  const { loadData, isEmptyFinancials } = await import("./localData");
  // Session 23, item 4 (owner): a record that can't be read (DECRYPT_FAILED) counts as data to protect,
  // so the caller asks before replacing it. It threw, and Profile's Restore from database stalled on it.
  try { return !isEmptyFinancials(await loadData(userId)); } catch { return true; }
}

/** A draft (docs/plans/import-file-date.md): this device's last sync says nothing about a file, so it isn't given. */
function fileWarningMessage(sourceLabel: string, file: unknown): string {
  const newest = newestChangeIn(file);
  return `${t("This will replace your data on this device with {source}.", { source: sourceLabel })}\n\n${newest ? `${t("The newest change in the file is from {when}.", { when: dayAndTime(newest) })} ` : ""}${t("Anything changed on this device after the file was saved will be lost. Continue?")}`;
}

function overwriteWarningMessage(sourceLabel: string): string {
  const last = getLastSyncTime();
  return last
    ? t("This will replace your local data with {source} (last synced {when}). Anything changed on this device since then will be lost. Continue?", { source: sourceLabel, when: dayAndTime(last) })
    : t("This will replace your local data with {source}. Anything changed on this device since then will be lost. Continue?", { source: sourceLabel });
}

// A non-2xx response isn't guaranteed to have a JSON body — a proxy/platform
// timeout or crash page can return plain HTML. Letting res.json() throw
// there falls into the same catch block as a genuine network failure below,
// misreporting "server unreachable" when it actually responded, just not
// with JSON. Parsing separately keeps those two failure modes distinct.
// Session 40 (owner, urgent): `error` is unknown, not a string. Our server only
// ever sends text there, but a platform answering in its place (Vercel's proxy
// when it can't reach the server, or the host with no service running) can send
// an object, which Profile printed as "✗ [object Object]". errorText is the one
// way a call reads it.
async function parseJsonSafe(res: Response): Promise<{ [key: string]: unknown } | null> {
  try { return await res.json(); } catch { return null; }
}

/** The response's own message when it is one (non-empty text); else the call's approved fallback. */
function errorText(json: { [key: string]: unknown } | null, fallback: string): string {
  const e = json?.error;
  return typeof e === "string" && e.trim() !== "" ? serverSays(e) : fallback;
}

export async function pushToServer(
  email: string, data: LocalFinancials,
  // "Reset all data" passes allowEmptyOverwrite: its own typed confirm already says the backup is replaced.
  // DI-15: the conflict merge passes `record: false` (the caller records once
  // it has stored the merged copy: recordMergeStored) and the sync time of the
  // copy it pulled as `baseSyncedAt`.
  // TODO 137 (owner, 2026-12-09, A): `leaving` is the upload Home sends as the page goes away. It waits for nothing
  // before its request (a closing page never runs what comes after a wait), carries no recovery token (D2: decrypting
  // it waits), and only updates a backup that exists (D2's guard: `existingOnly`).
  { allowEmptyOverwrite = false, record = true, baseSyncedAt: base, leaving = false }: { allowEmptyOverwrite?: boolean; record?: boolean; baseSyncedAt?: string; leaving?: boolean } = {},
): Promise<SyncResult> {
  const token = getSyncToken();
  if (!token) return { ok: false, error: later("Not signed in. Sign in again to sync.") };
  // Travel slice 0: a copy this device read from newer code isn't this code's to upload.
  if (isFromNewerVersion(data)) return { ok: false, newerVersion: true };
  // Only the person replaces a copy that can't be read: by deleting it, or with "Reset all data" (allowEmptyOverwrite).
  const uploader = syncingUserId(email);
  const damaged = () => !allowEmptyOverwrite && isBackupDamaged(uploader);
  if (damaged()) return { ok: false, unreadable: true, error: BACKUP_NOT_READ };
  // TODO 137: an empty copy's check (COPY-11) asks the server, so it isn't sent as the page goes away.
  if (leaving && !canSendWhenLeaving(data)) return { ok: false, notSent: true };
  // Nor is one whose strong token this tab hasn't made yet: making it takes a wait.
  const ready = strongTokenNow(email, token);
  if (leaving && !ready) return { ok: false, notSent: true };
  if (!leaving && !allowEmptyOverwrite && isEmptyFinancials(data) && !holdsDeletions(data) && !(await emptyOverwriteAllowed(email))) {
    return { ok: false, declined: true, error: EMPTY_PUSH_DECLINED };
  }
  if (damaged()) return { ok: false, unreadable: true, error: BACKUP_NOT_READ }; // the empty copy's own read found it
  // Registers this account's recovery-derived token server-side (if one
  // exists locally) so a future password reset can relink sync via
  // relinkSync below instead of hitting the old "server rejects every push
  // after a reset" limitation. Not when leaving (TODO 137, D2).
  let recoveryToken = leaving ? undefined : await getRecoveryTokenForSync(email);
  // 2.4.38: the last syncedAt this device actually observed (from its own
  // last successful push or pull) -- lets the server tell "I'm still
  // building on what I last saw" apart from "something else has moved the
  // server on since." Absent for a client that's never synced at all yet,
  // or one running before this field existed -- the server treats a missing
  // value as unknown rather than rejecting, so an old/mid-upgrade client
  // isn't broken by a server that now expects it.
  // DI-16: this account's own time; with none yet (session 9, owner), a base
  // older than any server copy, so the first push merges rather than lands.
  const syncing = syncingUserId(email);
  const baseSyncedAt = base ?? getLastSyncTime(syncing) ?? (syncing ? FIRST_PUSH_BASE : undefined);
  const build = clientBuild(); // TODO 154: the build this page came from
  // Encrypted server backup: the copy goes sealed. Leaving, nothing may wait before the request, so only a copy sealed
  // ahead goes; with a key here and none sealed, it isn't sent (the ordinary upload goes while the page is still here).
  let body: LocalFinancials | SealedCopy = data;
  if (leaving) {
    const ahead = sealedAheadFor(data);
    const id = syncingUserId(email);
    if (ahead) body = ahead;
    else if (id && keepsBackupKeys(id)) return { ok: false, notSent: true };
  } else {
    try {
      const made = await uploadBody(email, data);
      body = made.body;
      if (!made.sendCode) recoveryToken = undefined;
    } catch { return { ok: false, error: SEAL_FAILED }; }
  }
  try {
    const strongToken = ready ?? await strongTokenFor(email, token);
    const emailTicket = emailTicketFor(email);
    const res = await sendPush(JSON.stringify({
      email, data: body, token, strongToken, ...(recoveryToken ? { recoveryToken } : {}), ...(baseSyncedAt ? { baseSyncedAt } : {}), ...(build ? { build } : {}),
      ...(leaving ? { existingOnly: true } : {}), ...(isSealedCopy(body) ? { knowsWraps: true } : {}),
      ...(emailTicket ? { emailTicket } : {}), knowsEmailCode: true,
    }));
    const json = await parseJsonSafe(res);
    // TODO 154 (owner, 2026-12-07): the server refused an app older than the stored copy (reason "schema": the same stop
    // as a backup from newer code) or than its minimum build (reason "build"). Neither is retried.
    if (res.status === 409 && json?.code === "client_outdated") return json.reason === "build" ? { ok: false, outdatedBuild: true } : { ok: false, newerVersion: true };
    if (res.status === 409 && json?.code === "email_not_confirmed") return { ok: false, emailNotConfirmed: true, error: EMAIL_CODE.backupWaits };
    if (res.status === 409 && json?.code === "stale_push") {
      return { ok: false, conflict: true, error: STALE_PUSH_MESSAGE };
    }
    if (isSizeRefusal(res.status, json)) return { ok: false, tooLarge: true, error: BACKUP_TOO_LARGE };
    if (res.status === 401 && json?.code === "credentials_refused") {
      if (passwordChangedSince(token)) return { ok: false, unreachable: true, error: UNREACHABLE };
      return { ok: false, credentialsRefused: true, error: errorText(json, later("Invalid sync credentials for this account.")) };
    }
    // Encrypted server backup: the copy there is sealed and this device sent it plain (it has no backup key yet). The
    // same stop as refused credentials, with its own sentence, until a sign-in here.
    if (res.status === 409 && json?.code === "sealed_copy") {
      const id = syncingUserId(email);
      if (id) markBackupSealedElsewhere(id);
      return { ok: false, credentialsRefused: true, error: SEALED_ELSEWHERE_MESSAGE };
    }
    // Sealed backup keys (docs/plans/sealed-backup-keys.md): the server's readable copy has a newer recovery code than
    // this device's, which therefore can't encrypt it. It goes as before instead.
    if (res.status === 409 && json?.code === "recovery_code_changed") {
      if (leaving) return { ok: false, notSent: true };
      const here = keysHere(email);
      if (here && isSealedCopy(body)) {
        await dropOutdatedCode(here.userId, here.dek);
        return pushToServer(email, data, { allowEmptyOverwrite: true, record, baseSyncedAt: base }); // an empty copy was asked about above
      }
    }
    if (!res.ok) return { ok: false, error: errorText(json, serverTrouble(res.status)) };
    // TODO 137 (D2's guard): no copy on the server, so the leaving upload created none (the server's quiet answer).
    if (leaving && json?.ok === false && json.notFound === true) return { ok: false, noCopy: true };
    // A 200 that isn't our reply (a login page reached through a redirect, a
    // proxy glitch, a truncated body) is a real but different failure from
    // "couldn't reach the server at all". Session 41 (owner): it says so with the
    // approved server-problem sentence, as any answer not from our server does.
    if (json === null || typeof json.syncedAt !== "string") {
      return { ok: false, error: serverTrouble(res.status) };
    }
    if (uploader) clearBackupDamaged(uploader); // the server holds this device's copy now
    if (record) {
      // Session 8 (merged session 9): outside the network's catch, which read a storage
      // throw here as "Could not reach server" for a push the server took.
      const id = syncingUserId(email);
      try {
        if (id) recordSyncTime(id, json.syncedAt);
      } catch {
        return { ok: true, syncedAt: json.syncedAt, notRecorded: true };
      }
      await recordServerCopy(data);
    }
    return { ok: true, syncedAt: json.syncedAt };
  } catch (err) {
    const timedOut = (err as { name?: unknown } | null)?.name === "TimeoutError"; // AbortSignal.timeout's
    return { ok: false, unreachable: true, ...(timedOut ? { timedOut } : {}), error: UNREACHABLE };
  }
}

export type BackupChoice = "on" | "off-delete" | "off-keep";

/**
 * Records the owner's backup choice and performs its ONE network
 * consequence (audit 2.4.153). The only place the choice is written, so the
 * Profile switch and the load-time prompt cannot disagree about what a
 * choice does.
 *
 *   on          -> reads what's there, then uploads immediately, so the
 *                  server copy carries the choice and another device
 *                  pulling it sees backup on (uploadOverReadable)
 *   off-keep    -> no network at all; the existing copy is deliberately
 *                  left standing and will go stale
 *   off-delete  -> deletes the server copy. Never pushes first.
 *
 * The returned data carries the choice whatever the network did: a server
 * that could not be reached does not turn backup back on, and a failed
 * upload does not turn it off. The caller saves it and shows `result`.
 * `decidedAt` is a UTC instant.
 */
export async function applyBackupChoice(
  email: string, data: LocalFinancials, choice: BackupChoice, now: Date = new Date(),
): Promise<{ data: LocalFinancials; result: SyncResult | null }> {
  const next: LocalFinancials = { ...data, syncChoice: { enabled: choice === "on", decidedAt: now.toISOString() } };
  if (choice === "on") return { data: next, result: await uploadOverReadable(email, next) };
  if (choice === "off-delete") return { data: next, result: await deleteFromServer(email, getSyncToken() ?? "") };
  return { data: next, result: null };
}

/**
 * The first upload of a backup just turned on (docs/plans/damaged-backup-kept.md). An upload doesn't look at the copy it
 * replaces, so this reads it first, and sends nothing when the read fails: the reason comes back as the result. The read
 * waits out the server's wake-up, as the fetch on opening does.
 */
async function uploadOverReadable(email: string, data: LocalFinancials): Promise<SyncResult> {
  const there = await pullFromServer(email, { timeoutMs: FETCH_TIMEOUT_MS });
  if (!there.ok && !there.notFound) {
    const { ok, error, unreadable, unreachable, credentialsRefused } = there;
    return { ok, error, ...(unreadable ? { unreadable } : {}), ...(unreachable ? { unreachable } : {}), ...(credentialsRefused ? { credentialsRefused } : {}) };
  }
  return pushToServer(email, data);
}

export type ServerCopyProbe =
  | { kind: "copy"; hasRecoveryCode: boolean }
  | { kind: "none" }
  | { kind: "wrong-password" }
  | { kind: "unregistered" }
  | { kind: "unreachable" };

/**
 * What the server holds for this account, without changing anything
 * (FB-1b2). Regenerating a recovery code asks this before touching
 * anything, so it knows whether a server copy holds a code that must be
 * replaced through /relink.
 *
 * It's /pull with the bearer token, read for its status only. The body is
 * discarded, and like pullFromServer (session 11) it records no last-sync
 * time: that time is 2.4.38's stale-push baseline, and only a copy actually
 * stored here may move it.
 *
 *   copy           200: a copy exists and this device's password token is
 *                  the one it holds (sync.ts:255); hasRecoveryCode says
 *                  whether any recovery code is registered for it
 *   none           404 from the API itself: no copy at all
 *   wrong-password 401: a copy whose password token isn't this device's
 *   unregistered   401: a row with no password token at all (pre-token)
 *   unreachable    anything else, including a platform 404 page
 */
export async function probeServerCopy(email: string): Promise<ServerCopyProbe> {
  const token = getSyncToken();
  if (!token) return { kind: "unreachable" };
  try {
    const strongToken = await strongTokenFor(email, token);
    const res = await fetch(apiUrl("/api/sync/pull"), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email, strongToken }),
      signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
    });
    const json = await parseJsonSafe(res);
    // Session 41 (owner): only our server's own answers mean something here: its
    // sentence for no copy, its sentence for no credentials, its marker for a
    // wrong password. Anything else (Vercel's login wall, a proxy) is unreachable.
    const apiError = json !== null && typeof json.error === "string" ? json.error : null;
    if (res.status === 404 && apiError?.includes("No sync data found")) return { kind: "none" };
    if (res.status === 401 && apiError?.includes("no sync credentials registered")) return { kind: "unregistered" };
    if (res.status === 401 && json?.code === "credentials_refused") return { kind: "wrong-password" };
    if (res.ok && json !== null && typeof json.syncedAt === "string") return { kind: "copy", hasRecoveryCode: json.hasRecoveryCode === true };
    return { kind: "unreachable" };
  } catch {
    return { kind: "unreachable" };
  }
}

/**
 * Re-registers sync ownership after a password reset, proving it via the
 * *previous* recovery token instead of the (now-changed) sync token — see
 * server/src/routes/sync.ts's /relink. Called fire-and-forget from
 * auth.ts's recoverAccount; a failure here just leaves the pre-existing
 * "push rejected until manually cleared" limitation in place, not a new
 * regression.
 *
 * Sealed backup keys (docs/plans/sealed-backup-keys.md): with an encrypted copy the server changes nothing until it also
 * gets the copy's backup key wrapped for the new credentials. It hands the copy back, `rewrap` makes the wraps, and
 * they go with the credentials in one request (again, if the copy changed in between). An answer that's lost is asked
 * for once more: the old code still proves it. `cannotOpen`: nothing here opens the copy, so nothing was changed.
 * `unreadable`: the copy itself is damaged, so nothing was changed either.
 * `uncertain`: the wraps were sent and no answer came.
 */
export async function relinkSync(
  email: string, token: string, recoveryToken: string, oldRecoveryToken?: string,
  rewrap?: (copy: SealedCopy) => Promise<Rewrapped | "damaged" | null>,
): Promise<SyncResult & { cannotOpen?: true; uncertain?: true; rewrapped?: Rewrapped }> {
  let made: { keys: Rewrapped; copySyncedAt: string } | undefined;
  let lost = false;
  for (let attempt = 1; ; attempt++) {
    const r = await sendRelink(email, token, recoveryToken, oldRecoveryToken, made && { wraps: made.keys.wraps, copySyncedAt: made.copySyncedAt });
    if (r.ok) return made ? { ok: true, rewrapped: made.keys } : { ok: true };
    if (r.unreachable && made && !lost) { lost = true; made = undefined; continue; }
    if (!r.copy || !rewrap || attempt >= 5) return { ok: r.ok, error: r.error, ...(r.noCopy ? { noCopy: true } : {}), ...(r.unreachable ? { unreachable: true } : {}), ...(lost ? { uncertain: true as const } : {}) };
    const keys = await rewrap(r.copy.data);
    if (keys === "damaged") return { ok: false, unreadable: true, error: BACKUP_NOT_READ };
    if (!keys) return { ok: false, cannotOpen: true, error: CANNOT_OPEN_COPY };
    made = { keys, copySyncedAt: r.copy.syncedAt };
  }
}
export type Rewrapped = { bk: Uint8Array; wraps: BackupWraps };

/** One request of relinkSync's. `copy`: the encrypted copy, handed back to be wrapped again; nothing was changed. */
async function sendRelink(
  email: string, token: string, recoveryToken: string, oldRecoveryToken?: string, rewrap?: { wraps: BackupWraps; copySyncedAt: string },
): Promise<SyncResult & { copy?: { data: SealedCopy; syncedAt: string } }> {
  try {
    const strongToken = await strongTokenFor(email, token);
    const res = await fetch(apiUrl("/api/sync/relink"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, token, strongToken, recoveryToken, ...(oldRecoveryToken ? { oldRecoveryToken } : {}), ...(rewrap ? { rewrap } : {}) }),
      signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
    });
    const json = await parseJsonSafe(res);
    if (res.status === 409 && json?.code === "rewrap_needed" && isSealedCopy(json.data) && typeof json.syncedAt === "string") {
      return { ok: false, copy: { data: json.data, syncedAt: json.syncedAt }, error: later("Your backup is being updated by another device. Try again in a minute.") };
    }
    // DD-14: the server holds no copy for this address, so there was nothing to relink.
    if (res.status === 404 && json?.code === "no_copy") return { ok: false, noCopy: true, error: errorText(json, serverTrouble(res.status)) };
    if (!res.ok) return { ok: false, error: errorText(json, serverTrouble(res.status)) };
    return { ok: true };
  } catch {
    return { ok: false, unreachable: true, error: UNREACHABLE };
  }
}

// docs/plans/change-password.md: while this tab changes the password, and for a request sent just before, a refusal is
// about the password that was replaced. It's a failure to try again, not the stop a refused device gets.
let changingPassword = false;
function passwordChangedSince(token: string): boolean {
  const now = getSyncToken();
  return changingPassword || (now !== null && now !== token);
}
export async function whileChangingPassword<T>(change: () => Promise<T>): Promise<T> {
  changingPassword = true;
  try { return await change(); } finally { changingPassword = false; }
}

type Tokens = { token: string; strongToken: string };
export type PasswordChanged =
  /** `already`: the server had this password before this was asked, so this device doesn't know its copy's wraps. */
  | { kind: "changed"; rewrapped?: Rewrapped; already?: true }
  | { kind: "no-copy" | "wrong-password" | "uncertain" | "cannot-open" | "damaged" }
  | { kind: "refused"; error: string };

/**
 * The new password on the server, proven by the current one (server/src/routes/sync.ts, /change-password). As relinkSync:
 * an encrypted copy comes back to have its backup key wrapped under the new password, and the wrap goes in the same
 * request. An answer that's lost is asked for once more with the same request; `uncertain` when none comes.
 */
export async function changePasswordOnServer(
  email: string, current: Tokens, next: Tokens, rewrap: (copy: SealedCopy) => Promise<Rewrapped | "damaged" | null>,
): Promise<PasswordChanged> {
  let made: { keys: Rewrapped; copySyncedAt: string } | undefined;
  for (let attempt = 1, lost = false; attempt <= 6; attempt++) {
    let res: Response;
    try {
      res = await fetch(apiUrl("/api/sync/change-password"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email, ...current, newToken: next.token, newStrongToken: next.strongToken,
          ...(made ? { rewrap: { password: made.keys.wraps.password, copySyncedAt: made.copySyncedAt } } : {}),
        }),
        signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
      });
    } catch {
      if (lost) return { kind: "uncertain" };
      lost = true;
      continue;
    }
    const json = await parseJsonSafe(res);
    if (res.ok && json?.ok === true) return made ? { kind: "changed", rewrapped: made.keys } : { kind: "changed", ...(json.already === true ? { already: true as const } : {}) };
    if (res.status === 404 && json?.code === "no_copy") return { kind: "no-copy" };
    if (res.status === 401 && json?.code === "credentials_refused") return { kind: "wrong-password" };
    if (res.status === 409 && json?.code === "rewrap_needed" && isSealedCopy(json.data) && typeof json.syncedAt === "string") {
      const keys = await rewrap(json.data);
      if (keys === "damaged") return { kind: "damaged" };
      if (!keys) return { kind: "cannot-open" };
      made = { keys, copySyncedAt: json.syncedAt };
      continue;
    }
    // A platform's own answer in the server's place (a timeout page) says nothing about what the server did.
    if (res.status >= 500 || res.ok) {
      if (lost) return { kind: "uncertain" };
      lost = true;
      continue;
    }
    return { kind: "refused", error: errorText(json, serverTrouble(res.status)) };
  }
  return { kind: "refused", error: later("Your backup is being updated by another device. Try again in a minute.") };
}

/** Tells the server the person has saved their new recovery code, so the one before it ends. Best effort: this device's next upload does the same. */
export async function endOldRecoveryCode(email: string, recoveryToken: string): Promise<void> {
  try {
    await fetch(apiUrl("/api/sync/recovery-saved"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, recoveryToken }),
      signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
    });
  } catch { /* the next upload */ }
}

/**
 * Reads the server's copy and records nothing (session 11, owner): whoever
 * stores the copy records its time, once stored (recordRestoreStored,
 * recordMergeStored; sign-in and recovery). `timeoutMs` lets a background
 * fetch wait out Render's wake-up. `notFound` marks the API's own "no copy"
 * answer, apart from a failure.
 */
/**
 * TODO 153 (owner, 2026-12-09, D2): the pull's "no copy" text. It ended by telling people to push, and Push is gone. Shown by no screen as it is (Restore and Merge say their own sentences); sign-in on a device with no local
 * account recognises "no copy" by its start (auth.ts, signInFromSync), so that start stays.
 */
const NO_COPY_TEXT = later("No data on server yet.");

export async function pullFromServer(
  email: string,
  // Encrypted server backup: `unlock` is a secret typed for this read, before the account exists on this device (a
  // new device's sign-in, recovery). The key it opens is returned as `opened`, for the caller to keep once it does.
  { timeoutMs = SYNC_TIMEOUT_MS, unlock }: { timeoutMs?: number; unlock?: BackupUnlock } = {},
): Promise<{ ok: true; data: LocalFinancials; syncedAt: string; hasRecoveryCode: boolean; opened?: { bk: Uint8Array; wraps: BackupWraps } } | { ok: false; error: string; notFound?: true; unreachable?: true; accountLocked?: true; credentialsRefused?: true; cannotOpen?: true; unreadable?: true }> {
  const token = getSyncToken();
  if (!token) return { ok: false, error: later("Not signed in. Sign in again to sync.") };
  try {
    // Token travels as a header, not a query param — push/relink/delete
    // already send it in the POST body; a bearer secret in a URL is prone
    // to leaking via server access logs, browser history, and proxy/CDN
    // logs in ways a header isn't. The address travels in the body for the
    // same reason (2.4.165): Vercel's rewrite logs record a URL's search
    // params and Render's request logs record the whole URL.
    const res = await fetch(apiUrl("/api/sync/pull"), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      // Session 34: ask for "no copy" as a 200, so the browser doesn't log a 404 as an error. An older server
      // ignores the field and still answers 404, read below as before.
      body: JSON.stringify({ email, quietMissing: true, strongToken: await strongTokenFor(email, token) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await parseJsonSafe(res);
    const reader = syncingUserId(email);
    if (res.ok && json?.ok === false && json?.notFound === true) {
      if (reader) clearBackupDamaged(reader);
      return { ok: false, error: NO_COPY_TEXT, notFound: true };
    }
    // 2.4.22: a bare 404 status alone isn't enough to conclude "no account
    // for this email" -- that's also what a platform-level 404 (routing
    // misconfiguration, proxy error page, unmigrated deploy) looks like from
    // here. Only trust it when the body actually carries the API's own
    // error-shaped response, matching what /pull's real 404 branch returns.
    if (res.status === 404 && json && typeof json.error === "string") {
      if (reader) clearBackupDamaged(reader);
      return { ok: false, error: NO_COPY_TEXT, notFound: true };
    }
    // SEC-07 (session 25, item 4b; merged in session 28): a locked account's refusal carries the server's sentence and a flag.
    if (res.status === 429 && json?.accountLocked === true && typeof json.error === "string") return { ok: false, error: serverSays(json.error), accountLocked: true };
    if (res.status === 401 && json?.code === "credentials_refused") {
      if (passwordChangedSince(token)) return { ok: false, unreachable: true, error: UNREACHABLE };
      return { ok: false, credentialsRefused: true, error: errorText(json, later("Invalid sync credentials for this account.")) };
    }
    if (!res.ok) return { ok: false, error: errorText(json, serverTrouble(res.status)) };
    if (json === null || typeof json.syncedAt !== "string" || !("data" in json)) {
      return { ok: false, error: serverTrouble(res.status) }; // not our reply (session 41)
    }
    // Encrypted server backup: a sealed copy is opened here, so every caller gets the data as before.
    const copy = await openDownloaded(email, json.data, unlock);
    if (!copy) {
      // A sign-in or recovery says so in its own words; an automatic read stops sync until a sign-in here.
      if (unlock) return { ok: false, cannotOpen: true, error: CANNOT_OPEN_COPY };
      const id = syncingUserId(email);
      if (id) markBackupSealedElsewhere(id);
      return { ok: false, cannotOpen: true, credentialsRefused: true, error: SEALED_ELSEWHERE_MESSAGE };
    }
    // Refused here, so no caller restores it as an empty account, merges it or uploads over it.
    if (copy === "damaged" || !canReadCopy(copy.data)) {
      if (reader) markBackupDamaged(reader);
      return { ok: false, unreadable: true, error: BACKUP_NOT_READ };
    }
    if (reader) clearBackupDamaged(reader);
    if (reader && json.emailConfirmed === true) noteEmailConfirmed(reader, email);
    return { ok: true, data: copy.data, syncedAt: json.syncedAt, hasRecoveryCode: json.hasRecoveryCode === true, ...(copy.opened ? { opened: copy.opened } : {}) };
  } catch {
    return { ok: false, unreachable: true, error: UNREACHABLE };
  }
}

// Plan H 5d (owner, session 6): 2.4.52's detection, kept for one case only:
// a device's first merge, before it has a record of a last sync. That merge
// keeps this device's copy of these fields, as it always did, and says so.
//
// 2.4.52, detection-only. Field -> the human-readable label used in the
// notice sentence, listed in the order they should appear if several
// diverge at once. Deliberately just these six -- the finding's own scope
// -- not the broader "settings" fields (income, lbpRate, budgetRule, etc.)
// that same finding also names; those are a separate, vaguer category with
// a real risk of noisy false positives (e.g. a rate the user is actively
// updating on two devices), left for whenever non-transaction data gets a
// real merge design, not this half-day detection pass.
//
// SYNC-1 step 2 (2026-10-06): tracked balances left this list, because they
// merge now (lib/syncMerge.ts), as do the wishlist, custom categories,
// category rules and period closes. The SETTINGS below joined it, by the
// owner's decision: they stay "this device wins", and the notice names them.
//
// Third column (owner, 2026-10-07): the screen the notice sends you to.
// Assets and cards are both on My Finances (Other Assets; the card picker
// under Log an entry).
const NON_TRANSACTION_ENTITY_FIELDS = [
  ["goals", later("goals"), later("Goals")],
  ["debts", later("debts"), later("Debts")],
  ["recurring", later("recurring items"), later("Recurring")],
  ["assets", later("assets"), later("My Finances")],
  ["cards", later("cards"), later("My Finances")],
  ["yearPlan", later("year plan"), later("Year plan")],
] as const satisfies readonly (readonly [keyof LocalFinancials, string, string])[];

/** Settings, as the screens resolve them: an unset budget rule is 50/30/20, and an unset payday is the 1st. */
const INCOME = later("income"), LBP_RATE = later("LBP rate"), BUDGET_SPLIT = later("budget split"), PAYDAY = later("payday"), EF_TARGET = later("emergency fund target"), YEAR_PLAN = later("year plan");
const SETTINGS: readonly (readonly [string, (d: LocalFinancials) => unknown])[] = [
  [INCOME, (d) => d.income],
  [LBP_RATE, (d) => d.lbpRate],
  [BUDGET_SPLIT, (d) => {
    const rule = d.budgetRule ?? "50-30-20";
    return rule === "custom" ? { rule, needs: d.budgetCustomNeeds, wants: d.budgetCustomWants } : { rule };
  }],
  [PAYDAY, (d) => d.cycleStartDay ?? 1],
  [EF_TARGET, (d) => d.emergencyFundTargetMonths],
];

/**
 * 2.4.52, detection-only -- mergeAndPush merges transactions (Phase 2.7);
 * every other entity array still silently resolves "local wins," with no
 * signal to the user that a real divergence happened. This function does
 * NOT change that resolution -- a genuine per-entity merge is real,
 * undesigned future work (see mergeAndPush's own doc comment) -- it only
 * notices when local's pre-merge copy of one of these arrays differs from
 * what was actually on the server, so a silent overwrite becomes a visible
 * one instead of never being found out. A coarse whole-array comparison,
 * not a per-record diff: detecting IS the entire scope of this pass.
 */
export function detectNonTransactionDivergence(local: LocalFinancials, server: LocalFinancials): string[] {
  const diverged: string[] = [];
  for (const [field, label] of NON_TRANSACTION_ENTITY_FIELDS) {
    if (field === "yearPlan" && !(local.yearPlan && server.yearPlan)) continue; // the merge keeps the only one there is
    const localVal = local[field] ?? [];
    const serverVal = server[field] ?? [];
    if (stableStringify(localVal) !== stableStringify(serverVal)) diverged.push(label);
  }
  for (const [label, read] of SETTINGS) {
    if (stableStringify(read(local)) !== stableStringify(read(server))) diverged.push(label);
  }
  return diverged;
}
export interface MergeConflictDetail {
  /** What the merge kept -- same object as mergeTransactions' own conflicts array. */
  winner: StoredTransaction;
  /** What got silently overridden -- the OTHER side's pre-merge copy. This is what a "was $X" trace needs and mergeTransactions' own conflicts array can't provide on its own (it only ever returns the winner). */
  loser: StoredTransaction;
}

/** A close made on THIS device that lost to another device's earlier close of the same cycle (SYNC-1 step 2). */
/**
 * A close two devices made, as the notice tells it. `undoneClosedAt` (session
 * 38; approved as drafted, session 39): this device's close stood, and the other
 * close, made at that moment, was undone.
 */
export interface ReplacedCloseNotice { cycleLabel: string; standingClosedAt: string; undoneClosedAt?: string }

export type MergeAndPushResult =
  // mergedData is on the server, not yet on this device: store it, then recordMergeStored. If the store fails, record nothing.
  | { ok: true; syncedAt: string; addedFromServer: number; conflictsResolved: number; conflicts: StoredTransaction[]; conflictDetails: MergeConflictDetail[]; clashes: MergeClash[]; nonTransactionDivergence: string[]; replacedCloses: ReplacedCloseNotice[]; mergedData: LocalFinancials; firstSync: boolean; /** Item 7: the other device's edits inside a closed cycle. */ closedEdits: ClosedEdit[]; /** Session 10, item 2: another device's reset, when it cleared something here. */ resetElsewhere?: ResetElsewhere }
  | { ok: false; error: string; conflict?: boolean; newerVersion?: undefined; outdatedBuild?: undefined; /** ERR-03 (session 23, item 5): the merged push refused for size. */ tooLarge?: boolean; /** SEC-07 amended (session 26): refused for its credentials. */ credentialsRefused?: boolean; /** TODO 153 (D2): there's no backup to merge with; nothing was uploaded. Profile's Merge then uploads this device's copy. */ notFound?: true; /** The backup can't be read (lib/damagedBackup.ts). */ unreadable?: true }
  // Travel slice 0: the backup was written by newer code; nothing merged or pushed. The caller shows NEWER_BACKUP_MESSAGE.
  | { ok: false; newerVersion: true; error?: undefined; conflict?: undefined; outdatedBuild?: undefined; unreadable?: undefined }
  // TODO 154: the merged push met the server's build floor. The caller shows OUTDATED_BUILD_MESSAGE.
  | { ok: false; outdatedBuild: true; error?: undefined; conflict?: undefined; newerVersion?: undefined; tooLarge?: undefined; credentialsRefused?: undefined; unreadable?: undefined };

/**
 * Phase 2.7, sub-phase 2 -- wires mergeTransactions (sub-phase 1) into a
 * real pull-merge-push flow. Called on a stale_push conflict (2.4.38)
 * instead of only showing the static "resolve in Settings" indicator: pull
 * the server's current data, merge transactions with local's (both new-
 * elsewhere transactions survive, tombstones win, a genuine same-id
 * conflict resolves by updatedAt), push the merged result back.
 *
 * Plan H (SYNC-1 step 4): with a record of this device's last sync, goals,
 * debts, recurring items, assets, cards, settings and the histories merge
 * too (lib/syncMerge.ts), and each change both devices made is returned as a
 * clash for the notice to name. Without a record (the first merge after the
 * update), they keep this device's copy, as before, and 2.4.52's "may
 * differ" detection says so: that first merge only (owner, session 6).
 *
 * No server-side change: the server stores one opaque blob with zero
 * merge awareness (confirmed by reading server/src/routes/sync.ts), so
 * this pull/merge/push sequence is the entire mechanism, client-side only.
 *
 * DI-15: **the sync is NOT recorded here**, neither the time nor the sync
 * record. This device doesn't hold the merged copy until the caller stores
 * it; then the caller calls recordMergeStored. If the store fails, nothing is
 * recorded and nothing is dropped (owner, session 8): the time and the record
 * still describe the copy this device holds, so its next push meets a
 * conflict, and the merge that follows takes the other device's changes.
 * Recorded at the push, a failed store left a device whose next merge read
 * the other device's changes as its own edits and reverted them, and whose
 * next push landed without a conflict and overwrote the merged copy.
 */
export async function mergeAndPush(email: string, local: LocalFinancials): Promise<MergeAndPushResult> {
  const seen = await lastSeen();
  const pulled = await pullFromServer(email);
  if (!pulled.ok) return { ok: false, error: pulled.error, ...(pulled.credentialsRefused ? { credentialsRefused: true } : {}), ...(pulled.notFound ? { notFound: true as const } : {}), ...(pulled.unreadable ? { unreadable: true as const } : {}) };
  // Travel slice 0: never merged into, never written over.
  if (isFromNewerVersion(pulled.data)) return { ok: false, newerVersion: true };
  // Session 18: an older copy is brought up to this version before it's merged.
  const server = migrateIfOlder(pulled.data);

  // SYNC-1 step 2: the whole merge, not transactions alone. The wishlist,
  // categories, rules, tracked balances and period closes merge too
  // (lib/syncMerge.ts); everything else keeps this device's copy, as before.
  const result = mergeFinancials(local, server, new Date(), seen);
  const merged = result.transactions;
  const mergedData: LocalFinancials = result.data;
  const { conflictDetails, replacedCloses } = describeMerge(result);

  // Built on the copy just pulled, so the server takes it; this device's own
  // sync time stays where it was until the merged copy is stored.
  const pushed = await pushToServer(email, mergedData, { record: false, baseSyncedAt: pulled.syncedAt });
  // TODO 154: the merged push met a floor; said as the push itself would be.
  if (pushed.newerVersion) return { ok: false, newerVersion: true };
  if (pushed.outdatedBuild) return { ok: false, outdatedBuild: true };
  if (!pushed.ok) return { ok: false, error: pushed.error ?? later("Merge succeeded locally, but push failed."), conflict: pushed.conflict, ...(pushed.tooLarge ? { tooLarge: true } : {}), ...(pushed.credentialsRefused ? { credentialsRefused: true } : {}) };

  return {
    ok: true,
    syncedAt: pushed.syncedAt!,
    addedFromServer: merged.addedFromServer,
    conflictsResolved: merged.conflictsResolved,
    conflicts: merged.conflicts,
    conflictDetails,
    clashes: result.clashes,
    nonTransactionDivergence: seen ? [] : detectNonTransactionDivergence(local, server),
    replacedCloses,
    mergedData,
    firstSync: !seen,
    closedEdits: result.closedEdits,
    resetElsewhere: result.resetElsewhere,
  };
}

/**
 * Session 10 (DI-15 on pulls): a restore's copy is stored on this device, so
 * record its time. Restores call this after the store (pullFromServer
 * records nothing; session 11): recorded first, a store that failed left this device's old copy
 * on the server's newest time, and its next push overwrote the server's copy
 * without a conflict. False when storage refused the time: the copy is in
 * place, and the next push merges (FIRST_PUSH_BASE or the older time).
 */
export function recordRestoreStored(userId: string, syncedAt: string): boolean {
  try {
    recordSyncTime(userId, syncedAt);
    return true;
  } catch {
    return false;
  }
}

/**
 * DI-15: the conflict merge's copy is stored on this device, so record the
 * sync: its time (this device's next push builds on the merged copy) and the
 * sync record (plan H 5b: the server holds the merged copy, and so does this
 * device now).
 */
export async function recordMergeStored(userId: string, merged: { syncedAt: string; mergedData: LocalFinancials }): Promise<void> {
  try {
    recordSyncTime(userId, merged.syncedAt);
  } catch {
    // Unrecorded: the next push meets a conflict and merges again, finding nothing new.
  }
  await saveSeen(userId, merged.mergedData);
}

/** What a merge resolved, as the notice names it. Shared by the conflict merge and the fetch. */
function describeMerge(result: MergeFinancialsResult): { conflictDetails: MergeConflictDetail[]; replacedCloses: ReplacedCloseNotice[] } {
  // Each conflict's winner is verbatim either local's or server's pre-merge
  // copy (resolveTransactionConflict never synthesizes a third value) --
  // whichever one it ISN'T is the loser, the value that got silently
  // overridden. Needed so the eventual notice can say "was $X", not just
  // "something changed" (owner's instruction, 2026-09-01).
  // Each side as the merge saw it: after any close undo, which can soft-delete
  // a correction row on one side.
  const conflictDetails = result.transactions.conflicts.map((winner) => {
    const localOriginal = (result.localTransactions ?? []).find((t) => t.id === winner.id)!;
    const serverOriginal = (result.serverTransactions ?? []).find((t) => t.id === winner.id)!;
    const loser = JSON.stringify(winner) === JSON.stringify(localOriginal) ? serverOriginal : localOriginal;
    return { winner, loser };
  });
  const replacedCloses: ReplacedCloseNotice[] = [
    ...result.supersededFromLocal.map((r) => ({
      cycleLabel: closeLabelLong(r.standing), // TODO 171, PR 2: its stored dates
      standingClosedAt: r.standing.closedAt,
    })),
    ...result.closesUndoneElsewhere.map((r) => ({
      cycleLabel: closeLabelLong(r.standing), // TODO 171, PR 2: its stored dates
      standingClosedAt: r.standing.closedAt,
      undoneClosedAt: r.superseded.closedAt,
    })),
  ];
  return { conflictDetails, replacedCloses };
}

/** A background fetch waits out Render's free-tier wake-up (30 s or more), unlike an upload's 15 s. */
const FETCH_TIMEOUT_MS = 45_000;

export type FetchAndMergeResult =
  | { ok: true; skipped: true }
  | {
      ok: true;
      skipped?: undefined;
      mergedData: LocalFinancials;
      /** The server's copy as fetched: record it (saveSeen) once mergedData is stored. */
      serverCopy: LocalFinancials;
      /** The merge brought something this device didn't have. */
      localChanged: boolean;
      /** The merged copy holds something the server lacks, in the fields that merge. */
      serverBehind: boolean;
      addedFromServer: number;
      conflictDetails: MergeConflictDetail[];
      /** Plan H: changes both devices made, settled by edit time. */
      clashes: MergeClash[];
      /** 2.4.52's labels, on a device's first merge only (no record of a last sync yet); else empty. */
      nonTransactionDivergence: string[];
      /** This device had no record of a last sync before this merge (session 7: its clash records are taken as shown). */
      firstSync: boolean;
      replacedCloses: ReplacedCloseNotice[];
      /** Item 7: the other device's edits inside a closed cycle. */
      closedEdits: ClosedEdit[];
      /** Session 10, item 2: another device's reset, when it cleared something here. */
      resetElsewhere?: ResetElsewhere;
    }
  | { ok: false; error: string; notFound?: true; newerVersion?: undefined; /** SEC-07 amended (session 26): refused for its credentials. */ credentialsRefused?: true; /** The backup can't be read (lib/damagedBackup.ts). */ unreadable?: true }
  // Travel slice 0: the backup was written by newer code; nothing merged. Not a failure: the caller shows NEWER_BACKUP_MESSAGE.
  | { ok: false; newerVersion: true; error?: undefined; notFound?: undefined; unreadable?: undefined };

/** The same records, whatever order the two copies hold them in. */
function sameRecords(a: LocalFinancials, b: LocalFinancials, fields: readonly (keyof LocalFinancials)[] = MERGED_FIELDS): boolean {
  const canon = (d: LocalFinancials, k: keyof LocalFinancials) => {
    const v = d[k];
    return Array.isArray(v) ? v.map((x) => stableStringify(x)).sort() : stableStringify(v ?? {});
  };
  return fields.every((k) => stableStringify(canon(a, k)) === stableStringify(canon(b, k)));
}

/**
 * SYNC-1 step 3 (DI-10): fetch the server's copy and merge it into this
 * device's, for the dashboard to run when ESSA opens or comes back into view
 * with backup on. The caller applies the result; this reaches the network
 * once, for the pull, and never pushes.
 *
 * - **The sync time is NOT recorded.** The merge keeps this device's copy of
 *   goals, debts, recurring items, assets, cards and settings, so the
 *   server's data was not taken in full. Recorded, this device's next push
 *   would land without a conflict and silently overwrite the other device's
 *   edits to those fields, with no notice naming them. Unrecorded, that push
 *   meets mergeAndPush exactly as it does without this fetch.
 * - **The merge runs against `currentLocal()` read when the pull lands**, so
 *   an edit made while the server woke up is part of it. Null (signed out
 *   meanwhile) skips.
 * - **`serverBehind` counts only the fields that merge.** A difference in the
 *   others is not a reason to push: this device merely being opened would
 *   overwrite the other device's newer edits to them.
 */
export async function fetchAndMerge(email: string, currentLocal: () => LocalFinancials | null): Promise<FetchAndMergeResult> {
  const seen = await lastSeen();
  const pulled = await pullFromServer(email, { timeoutMs: FETCH_TIMEOUT_MS });
  if (!pulled.ok) return { ok: false, error: pulled.error, ...(pulled.notFound ? { notFound: true as const } : {}), ...(pulled.credentialsRefused ? { credentialsRefused: true as const } : {}), ...(pulled.unreadable ? { unreadable: true as const } : {}) };
  if (isFromNewerVersion(pulled.data)) return { ok: false, newerVersion: true };
  // Session 18: an older copy is brought up to this version before it's
  // merged, and it's the migrated copy the record of the last sync is taken
  // from, so the next merge doesn't read the migration as the server's change.
  const server = migrateIfOlder(pulled.data);
  const local = currentLocal();
  if (!local) return { ok: true, skipped: true };
  const result = mergeFinancials(local, server, new Date(), seen);
  // Plan H 5b: under the rule, more fields merge, so more fields can differ.
  // Travel slice 0: and the fields newer code wrote, so this device stores them.
  const unknown = Object.keys({ ...unknownFieldsOf(local), ...unknownFieldsOf(server) }) as (keyof LocalFinancials)[];
  const fields = [...(seen ? [...MERGED_FIELDS, ...RULE_FIELDS] : MERGED_FIELDS), ...unknown];
  return {
    ok: true,
    mergedData: result.data,
    serverCopy: server,
    localChanged: !sameRecords(result.data, local, fields),
    // Session 18 (found in the live check): a copy older than this code is behind
    // by its shape alone, so the merged copy is pushed to replace it; a device
    // still on older code then stops syncing (slice 0's rule 2) instead of
    // carrying on against the old copy.
    serverBehind: schemaVersionOf(pulled.data) < CURRENT_SCHEMA_VERSION || !sameRecords(result.data, server, fields),
    addedFromServer: result.transactions.addedFromServer,
    clashes: result.clashes,
    nonTransactionDivergence: seen ? [] : detectNonTransactionDivergence(local, server),
    firstSync: !seen,
    closedEdits: result.closedEdits,
    resetElsewhere: result.resetElsewhere,
    ...describeMerge(result),
  };
}

/**
 * Session 28, item 3 (owner; merged in session 29): a kept copy merged into this account's data
 * the way a fetched copy is (fetchAndMerge): brought up to this version, merged
 * with this device's record of its last sync under the fingerprint rule and the
 * deletion records, and described for the usual notice. A copy from newer code
 * isn't merged.
 */
export async function mergeCopyIntoLocal(local: LocalFinancials, copy: LocalFinancials) {
  if (isFromNewerVersion(copy)) return { newerVersion: true as const };
  const seen = await lastSeen();
  const other = migrateIfOlder(copy);
  const result = mergeFinancials(local, other, new Date(), seen);
  return {
    newerVersion: false as const,
    mergedData: result.data,
    addedFromServer: result.transactions.addedFromServer,
    clashes: result.clashes,
    nonTransactionDivergence: seen ? [] : detectNonTransactionDivergence(local, other),
    firstSync: !seen,
    closedEdits: result.closedEdits,
    resetElsewhere: result.resetElsewhere,
    ...describeMerge(result),
  };
}

/**
 * Phase 2.7, sub-phase 3 -- the actual wording a user sees after an
 * automatic merge. Pure and separately testable so the wording rules
 * (owner's instruction, 2026-09-01) can be verified without a live sync:
 * 2 or fewer conflicts are named inline (what changed, what it was); 3 or
 * more collapse to a count plus a signal to review, rather than a wall of
 * text in a toast. Silence (empty string) only when there is truly
 * nothing to report -- a merge that added nothing and resolved nothing
 * (e.g. only non-transaction fields differed, which this phase doesn't
 * detect -- see 2.4.52) stays quiet, matching today's roughly-silent
 * successful-sync behavior.
 */
export function buildMergeNoticeText(
  addedFromServer: number,
  conflictDetails: MergeConflictDetail[],
  // Plan H 5d: what both devices changed outside transactions (a goal, a
  // setting...), settled by edit time. One sentence each, after what
  // arrived; they count toward the three-or-more collapse. They replace
  // 2.4.52's "may differ" sentences (owner, session 5).
  clashes: MergeClash[] = [],
  // SYNC-1 step 2: a close made on this device that another device's
  // earlier close of the same cycle replaced. Told plainly, because the owner
  // made it and it was undone.
  replacedCloses: ReplacedCloseNotice[] = [],
  // 2.4.52's labels (detectNonTransactionDivergence), on a device's first
  // merge only, before it has a record of a last sync (owner, session 6).
  nonTransactionDivergence: string[] = [],
  // Item 7 (owner, session 8): the other device's one-sided edits inside a
  // closed cycle. Owner-approved wording (lib/closedEditNotice.ts, session 9).
  closedEdits: ClosedEdit[] = [],
  // Session 10, item 2 (owner-approved wording, session 11): another device's
  // "Reset all data", when this merge cleared what this device held. First,
  // before what else the merge did (lib/resetNotice.ts).
  resetElsewhere?: ResetElsewhere,
): { text: string; showReviewLink: boolean } {
  const parts: string[] = [];
  if (addedFromServer > 0) {
    parts.push(tn(addedFromServer, "Merged with your other device — {n} new transaction added.", "Merged with your other device — {n} new transactions added."));
  }
  // "Kept the newer edit" only when one copy is newer (owner, 2026-10-07):
  // both carry an edit time and the kept one's is later, or only the kept one
  // carries one -- every write has stamped a time since 2.6.3(c), so the
  // unstamped copy's last edit came first (the merge sorts it as older too).
  // Anything else gets its own sentence after what arrived: a tie (the same
  // recorded time; the content tie-break decided) in the owner's tie wording,
  // and two copies with no time at all in the owner's "different versions"
  // wording (session 3), which claims neither a moment nor who changed it.
  const at = (t: StoredTransaction) => (t.updatedAt ? new Date(t.updatedAt).getTime() : null);
  const isNewer = (d: MergeConflictDetail) => {
    const w = at(d.winner), l = at(d.loser);
    return w !== null && (l === null || w > l);
  };
  const isTie = (d: MergeConflictDetail) => at(d.winner) !== null && at(d.winner) === at(d.loser);
  // DI-12 (owner, 2026-10-07): the notice never describes a deleted or
  // purged record. The merge no longer reports one as a conflict; this holds
  // the line for any caller.
  const gone = (t: StoredTransaction) => t.deletedAt != null || t.purgedAt != null;
  const described = conflictDetails.filter((d) => !gone(d.winner) && !gone(d.loser));
  // Item 7 (owner, session 8): a transaction both devices changed reaches the
  // overridden device as a clash record, named in the same sentences as this
  // merge's own conflicts. A record for a transaction this merge already
  // names (the merging device's own) isn't named twice.
  const txClashes = clashes.filter((c): c is Extract<MergeClash, { kind: "transaction" }> =>
    c.kind === "transaction" && !described.some((d) => d.winner.id === (c as { key?: string }).key));
  const otherClashes = clashes.filter((c): c is Exclude<MergeClash, { kind: "transaction" }> => c.kind !== "transaction");
  // Session 9 (owner): each amount in its own currency (noticeMoney).
  const named: { name: string; kept: string; other: string; how: "newer" | "tie" | "versions" }[] = [
    ...described.map((d) => ({ name: d.winner.description, kept: noticeMoney(d.winner.amount, d.winner.currency), other: noticeMoney(d.loser.amount, d.loser.currency), how: isNewer(d) ? "newer" as const : isTie(d) ? "tie" as const : "versions" as const })),
    ...txClashes.map((c) => ({ name: c.name, kept: noticeMoney(c.kept, c.keptCurrency), other: noticeMoney(c.other, c.otherCurrency), how: c.how })),
  ];
  // Three or more conflicts in all (owner, session 4): one line for them
  // all, with the review link, in place of every sentence below; one or two
  // keep their own. It retires 2026-09-01's "N edit conflicts resolved (kept
  // the most recent edit each time)".
  const collapsed = named.length + otherClashes.length >= 3;
  const edits = collapsed ? [] : named.filter((n) => n.how === "newer");
  const undated = collapsed ? [] : named.filter((n) => n.how !== "newer");
  // The review link opens the Transactions screen's conflict view, so only when a transaction is among them.
  const showReviewLink = collapsed && described.length > 0;
  // The owner's wording (2026-12-07): each later edit its own sentence, after the additions line.
  const mainText = parts.join(" ");
  const collapseLine = collapsed
    ? collapsedConflictLine([
        ...named.map((n) => ({ kind: "transaction", name: n.name })),
        ...otherClashes.map((c) => ({ kind: c.kind, name: c.kind === "setting" ? settingName(c.setting) : c.name })),
      ])
    : "";

  // Owner's wording (2026-10-06, -07). A sentence for the lists and one for
  // the settings, each naming only what differs, in their own order:
  //   lists:    "Your goals, debts, recurring items, assets or cards may
  //             differ from your other device — this device's copy was kept.
  //             Check Goals, Debts, Recurring and My Finances if something
  //             looks off." -- the screens of the lists that differ, each once;
  //   settings: "Your income and LBP rate may differ ... was kept.
  //             Check Setup, Budget and Currency if something looks off." --
  //             income, payday and the emergency fund target are on Setup,
  //             the budget split on Budget, the LBP rate on Currency.
  const differs = (label: string) => nonTransactionDivergence.includes(label);
  const lists = NON_TRANSACTION_ENTITY_FIELDS.filter(([, label]) => differs(label));
  const settings = SETTINGS.map(([label]) => label).filter(differs).map(said);
  const listScreens = [...new Set(lists.map(([, , screen]) => said(screen)))];
  const sentences = [
    resetElsewhere ? RESET_ELSEWHERE_SENTENCE(resetElsewhere) : "",
    mainText,
    ...edits.map((n) => droppedValueSentence(n.name, n.kept, n.other, n.how)),
    collapseLine,
    ...undated.map((n) => droppedValueSentence(n.name, n.kept, n.other, n.how)),
    ...(collapsed ? [] : otherClashes.map(clashSentence)),
    // Item 7 (owner-approved, session 9): the other device's edits inside a closed cycle.
    ...closedEdits.map(CLOSED_EDIT_SENTENCE),
    lists.length
      ? t("Your {names} may differ from your other device — this device's copy was kept. Check {screens} if something looks off.", { names: oneOf(lists.map(([, label]) => said(label))), screens: listed(listScreens) })
      : "",
    settings.length
      ? t("Your {names} may differ from your other device — this device's copy was kept. Check Setup, Budget and Currency if something looks off.", { names: listed(settings) })
      : "",
    // DI-11 (owner's wording, 2026-10-07): the undone close's note is shown in
    // the account's Close history on Balance Check, so the notice says where.
    ...replacedCloses.map((r) => r.undoneClosedAt
      // Session 38 (approved as drafted, session 39): this device's close stood.
      ? t("Two devices closed {cycle}. The earlier close, made on {first}, stands; the later one, made on {second}, was undone, and any note written on it stays visible under Close history on Balance Check.", { cycle: r.cycleLabel, first: closeMomentLabel(r.standingClosedAt), second: closeMomentLabel(r.undoneClosedAt) })
      : t("Two devices closed {cycle}. The earlier close, made on another device on {first}, stands; this device's close was undone, and any note you wrote on it stays visible under Close history on Balance Check.", { cycle: r.cycleLabel, first: closeMomentLabel(r.standingClosedAt) })),
  ].filter(Boolean);
  return sentences.length ? { text: sentences.join(" "), showReviewLink } : { text: "", showReviewLink: false };
}

/**
 * Plan H 5d. Each setting by the name the owner approved for the retired
 * "may differ" sentence (2026-10-06, -07).
 */
const SETTING_NAMES: Record<SettingKey, string> = {
  income: INCOME, lbpRate: LBP_RATE, budget: BUDGET_SPLIT, payday: PAYDAY, efTarget: EF_TARGET,
  earlySalary: later("early salary"), // review of 12 Dec: drafted for the owner's word
  yearPlan: YEAR_PLAN,
};
const settingName = (key: SettingKey) => said(SETTING_NAMES[key]);
/** Each setting's value as the sentence shows it (owner-approved, session 6). */
function settingValueText(setting: SettingKey, v: unknown): string {
  switch (setting) {
    case "income": return inCurrency(Number(v), "USD", 2, 0);
    case "lbpRate": return t("{rate} per $1", { rate: lira(Number(v)) }); // session 52 (owner, R14): the one rate format
    case "payday": {
      const n = Number(v);
      return t("the {day}", { day: dayOfMonth(n) });
    }
    case "efTarget": return tn(Number(v), "{n} month", "{n} months");
    case "earlySalary": { // review of 12 Dec: drafted for the owner's word. The days it came, or none.
      const days = Array.isArray(v) ? (v as string[]) : [];
      return days.length ? days.map((d) => fmtDate(d)).reduce((list, last) => t("{names} and {last}", { names: list, last })) : t("no early salary");
    }
    case "budget": {
      const b = v as { rule: string; needs?: number; wants?: number };
      if (b.rule !== "custom") return BUDGET_RULES[b.rule as keyof typeof BUDGET_RULES]?.label ?? b.rule;
      const needs = b.needs ?? 0, wants = b.wants ?? 0;
      return `${needs} / ${wants} / ${100 - needs - wants}`;
    }
    case "yearPlan": return ""; // never shown: a plan has no one figure (clashSentence)
  }
}
/** Each kind's noun (owner-approved, session 6). */
const CLASH_NOUNS = {
  goal: (name: string) => t('the goal "{name}"', { name }), debt: (name: string) => t('the debt "{name}"', { name }),
  recurring: (name: string) => t('the recurring payment "{name}"', { name }), asset: (name: string) => t('the asset "{name}"', { name }),
  wishlist: (name: string) => t('the wishlist item "{name}"', { name }), category: (name: string) => t('the category "{name}"', { name }),
  rule: (name: string) => t('the category rule "{name}"', { name }),
  trip: (name: string) => t('the trip "{name}"', { name }), // travel slice 2 (merged in session 19, 15d791f): approved in session 17
  foreignEntry: (name: string) => t('the foreign cash entry "{name}"', { name }), // foreign cash, model 2: approved in session 19
  lent: (name: string) => t('the loan to "{name}"', { name }), // docs/plans/money-lent.md: drafted, waiting for the owner
  trackedBalance: (name: string) => t('the tracked balance "{name}"', { name }), // session 38: drafted; approved as drafted, session 39
} as const;

/**
 * Plan H 5d: one change both devices made, as the notice says it. Approved
 * (owner, session 5): 'Both devices changed the goal "<name>" — kept the
 * later change.' and "Both devices changed your <setting> — kept <value>
 * (the other device had <value>)." Other kinds use the goal's sentence with
 * their own noun; a pick that is not the later edit (equal times, or none)
 * claims no "later". Both approved in session 6.
 */
/**
 * The owner's wording (2026-12-07): a transaction both devices changed, which figure was kept and which wasn't. "Kept the
 * later change" only when the kept edit is the later one; at the same moment, or with no edit time on either, "Kept <kept>."
 */
function droppedValueSentence(name: string, kept: string, other: string, how: "newer" | "tie" | "versions"): string {
  const what = t('"{text}"', { text: name });
  if (how === "newer") return keptLater(what, kept, other);
  if (how === "tie") return t("Both devices changed {what} at the same moment. Kept {kept}. The other change, {other}, wasn't kept.", { what, kept, other });
  return t("Your devices had different versions of {what}. Kept {kept}. The other version, {other}, wasn't kept.", { what, kept, other });
}

const keptLater = (what: string, kept: string, other: string) =>
  t("Both devices changed {what}. Kept the later change, {kept}. The other change, {other}, wasn't kept.", { what, kept, other });

export function clashSentence(c: MergeClash): string {
  // Phase 2.8.5d: two devices' corrections to one account. DRAFT wording (lib/correctionNotice.ts).
  if (c.kind === "correction") return correctionSentence(c);
  // Item 7: a transaction's record, in the approved transaction sentences.
  if (c.kind === "transaction") return droppedValueSentence(c.name, noticeMoney(c.kept, c.keptCurrency), noticeMoney(c.other, c.otherCurrency), c.how);
  // The owner's wording (2026-12-07). A setting's merge keeps the later edit only when both carry an edit time, and the record
  // doesn't say which: "Kept <value>." alone.
  if (c.kind === "setting") {
    if (c.setting === "yearPlan") return t("Both devices changed {what}. Kept the later change.", { what: t("your year plan") });
    return t("Both devices changed your {setting}. Kept {kept}. The other change, {other}, wasn't kept.", { setting: settingName(c.setting), kept: settingValueText(c.setting, c.kept), other: settingValueText(c.setting, c.other) });
  }
  // TODO 145's E3 (owner-decided 2026-12-01; the owner's wording, 2026-12-07): an asset both devices changed says which
  // figure was kept and which wasn't, when the record has them; without figures (names only, a missing value, a record from
  // before), the same sentence's first part. The other kinds keep the approved sentence below.
  const what = CLASH_NOUNS[c.kind](c.name);
  if (c.kind === "asset" && c.later && c.kept !== undefined && c.other !== undefined) return keptLater(what, noticeMoney(c.kept, c.currency), noticeMoney(c.other, c.currency));
  return c.later
    ? t("Both devices changed {what}. Kept the later change.", { what })
    : t("Your devices had different versions of {what} — ESSA kept one of them.", { what });
}

/**
 * The merge notice's one line at three or more conflicts (owner's wording,
 * session 4): the count, "transactions" when every conflict is one and
 * "items" when they span kinds, and the first two different names. Today
 * only transactions reach the notice; SYNC-1 step 4 adds other kinds.
 */
export function collapsedConflictLine(conflicts: readonly { kind: string; name: string }[]): string {
  const names = listed([...new Set(conflicts.map((c) => c.name))].slice(0, 2).map((text) => t('"{text}"', { text })));
  return conflicts.every((c) => c.kind === "transaction")
    ? tn(conflicts.length, "Your devices had different versions of {n} transaction, including {names} — ESSA kept one of each.", "Your devices had different versions of {n} transactions, including {names} — ESSA kept one of each.", { names })
    : tn(conflicts.length, "Your devices had different versions of {n} item, including {names} — ESSA kept one of each.", "Your devices had different versions of {n} items, including {names} — ESSA kept one of each.", { names });
}

/**
 * When a close was made, as the notice says it: "27 Sep 2026, 11:00", local
 * time. The day reads DD/MM/YYYY, as every date does (Q26, session 22).
 */
export function closeMomentLabel(iso: string): string {
  const d = new Date(iso);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return `${dayLabel(d)}, ${hm}`;
}

/** This account's sync time on this device (the signed-in account's by default), or null. */
export function getLastSyncTime(userId: string | null = getSession()?.userId ?? null): string | null {
  if (typeof window === "undefined" || !userId) return null;
  // Session 9 (owner): the old browser-wide value is no account's. It's removed
  // when found; an account with no time of its own pushes on FIRST_PUSH_BASE.
  if (localStorage.getItem(LEGACY_LAST_SYNC_KEY) !== null) localStorage.removeItem(LEGACY_LAST_SYNC_KEY);
  const at = localStorage.getItem(lastSyncKey(userId));
  return at === FIRST_PUSH_BASE ? null : at; // forgotten by a restore on this device alone (syncBase): no time to show or build on
}

const AUTO_PULL_KEY_PREFIX = "essa_auto_pull_done_";

/** Whether the one-time "pull on first load of an empty account" (see app/page.tsx) has already been attempted for this user on this device. Scoped per-userId, not global, so signing into a second account on the same browser still gets its own attempt. */
export function hasAutoPulled(userId: string): boolean {
  if (typeof window === "undefined") return true;
  return localStorage.getItem(AUTO_PULL_KEY_PREFIX + userId) === "1";
}

export function markAutoPulled(userId: string): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(AUTO_PULL_KEY_PREFIX + userId, "1");
}

/**
 * Removes this account's synced backup (and everything derived from it in
 * the analytics warehouse) from the server. Called fire-and-forget from
 * auth.ts's deleteAccount — local deletion is immediate either way; this is
 * best-effort cleanup so a deleted account doesn't leave a backup behind
 * indefinitely (see the Privacy Policy's Deleting your data section).
 */
export async function deleteFromServer(email: string, token: string): Promise<SyncResult> {
  try {
    const strongToken = await strongTokenFor(email, token);
    const res = await fetch(apiUrl("/api/sync"), {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, token, strongToken }),
      signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
    });
    const json = await parseJsonSafe(res);
    if (!res.ok) {
      const text = errorText(json, "");
      return text ? { ok: false, error: text } : { ok: false, serverStatus: res.status, error: serverTrouble(res.status) };
    }
    const id = syncingUserId(email);
    if (id) clearBackupDamaged(id); // nothing left there to protect
    return { ok: true };
  } catch {
    return { ok: false, unreachable: true, error: UNREACHABLE }; // ERR-05 (session 23, item 6; approved and merged in session 24, 070f457)
  }
}

/**
 * Checks whether this email already has synced data from some other
 * device — the only cross-device signal the server can give, since sign-up
 * itself never touches it (see routes/auth.ts). Best-effort UX warning,
 * not a hard block: returns false on any network failure so an offline or
 * server-down moment never prevents signing up. The address goes in the
 * body, never the URL, so it stays out of the hosts' request logs (2.4.165).
 */
export async function checkEmailExists(email: string): Promise<boolean> {
  return (await serverCopyExists(email)) === true;
}

/**
 * Session 10, item 5: the same question, with "not known" kept apart: null
 * when there's no answer, an error, or an answer that isn't one. For a claim
 * that there's no copy, which only the server's own "no" supports.
 */
export async function serverCopyExists(email: string): Promise<boolean | null> {
  try {
    const res = await fetch(apiUrl("/api/auth/check-email"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const json = await parseJsonSafe(res);
    return typeof json?.exists === "boolean" ? json.exists : null;
  } catch {
    return null;
  }
}
