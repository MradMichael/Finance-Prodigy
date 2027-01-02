import { Router, type Request, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { Prisma } from "../generated/prisma/client";
import { deleteAllDataForEmail } from "../lib/normalizeSync";
import { emailRef } from "../lib/emailRef";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";
import { emailSchema, tokenSchema } from "../lib/validation";
import { lockedSentence, type AccountLimit } from "../lib/accountLimit";
import { COPY_LIMIT_SENTENCE, type CopyCreationLimit } from "../lib/copyCreationLimit";
import { clientAddress } from "../lib/clientKey";
import { ticketHolds, type EmailCheck } from "../lib/emailCheck";
import { checkCredentials, hashToken, hashToKeep, hashesEqual } from "../lib/syncCredentials";
import { buildSchema, belowBuildFloor, minClientBuiltAt, pushedSchemaVersion, storedSchemaVersion, isSealedData, OUTDATED_BUILD_SENTENCE, OUTDATED_SCHEMA_SENTENCE, SEALED_COPY_SENTENCE, OLD_APP_REWRAP_SENTENCE, rewrapSchema, passwordRewrapSchema, storedSealed, withoutPrevious, sameWraps, type StoredSealed } from "../lib/clientVersion";

// SEC-07 (owner, session 25, item 4b; amended session 26; merged in session 28): pull, push, relink
// and delete count wrong credentials per account and client address (lib/accountLimit.ts); an address that
// signed in to the account lately gets through the account's lock. A client
// refused for its credentials (code "credentials_refused") stops its automatic
// requests until a sign-in, so a stale device fails once (client lib/syncRefused.ts).
const accountLimit = (req: Request): AccountLimit => req.app.locals.accountLimit as AccountLimit;
/** A locked account is refused here, before any lookup or comparison. True when refused. */
async function refuseIfLocked(req: Request, res: Response, email: string): Promise<boolean> {
  const ms = await accountLimit(req).lockedFor(email, clientAddress(req));
  if (!ms) return false;
  const seconds = Math.ceil(ms / 1000);
  logger.warn("sync_denied_account_locked", { emailRef: emailRef(email), userAgent: req.header("user-agent") ?? null, retryAfterSeconds: seconds });
  res.setHeader("Retry-After", String(seconds));
  res.status(429).json({ error: lockedSentence(ms), accountLocked: true, retryAfterSeconds: seconds });
  return true;
}

// SEC-05 (owner, session 30, DECISIONS_PENDING entry 10 (a)): creating a new server copy is limited per
// client address (lib/copyCreationLimit.ts); pushes to a copy that exists aren't counted.
const copyCreationLimit = (req: Request): CopyCreationLimit => req.app.locals.copyCreationLimit as CopyCreationLimit;
class CopyLimitError extends Error {}

// docs/plans/email-code.md: a new copy is made only for an address whose owner confirmed it. Nothing else here asks.
const emailCheck = (req: Request): EmailCheck => req.app.locals.emailCheck as EmailCheck;
/** The app says the same in its own words (client/lib/emailCodeMessages.ts); this is for one that shows the server's. */
export const EMAIL_NOT_CONFIRMED_SENTENCE = "Backup hasn't started. Confirm your email address first.";
class EmailNotConfirmedError extends Error {}

const router = Router();

/**
 * Neon's pooled connection can intermittently fail to establish the
 * dedicated backend an interactive transaction needs — observed directly
 * against this project's own pooler in two different shapes: a connection-
 * level PrismaClientInitializationError ("Can't reach database server"),
 * and P2028 ("Transaction API error: Unable to start a transaction in the
 * given time") once the pooler is under real load. Both are infrastructure
 * flakiness, separate from and far more often than a genuine P2034 write
 * conflict (which already has its own 409 contract below and is
 * deliberately NOT retried here, since that's a real conflict the client
 * should decide whether to retry). A short bounded retry keeps a routine
 * push/relink from failing outright on a blip that a fraction of a second
 * would have resolved on its own.
 *
 * Through the pg driver adapter, "can't reach the database" arrives as a
 * known request error with a connection code rather than as an
 * initialization error, so both shapes are covered.
 */
const CONNECTION_ERROR_CODES = new Set([
  "P1001", // can't reach the database server
  "P1002", // the server was reached but timed out
  "P1017", // the server closed the connection
  "P2028", // unable to start a transaction in the given time
]);

export function isRetryableTransactionError(err: unknown): boolean {
  if (err instanceof WriteRaceError) return true; // TODO 154: read again, and check again against what's there now
  if (err instanceof Prisma.PrismaClientInitializationError) return true;
  if (err instanceof Prisma.PrismaClientKnownRequestError && CONNECTION_ERROR_CODES.has(err.code)) return true;
  return false;
}

async function withTransactionRetry<T>(fn: () => Promise<T>): Promise<T> {
  const MAX_ATTEMPTS = 3;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (isRetryableTransactionError(err) && attempt < MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, 250 * attempt));
        continue;
      }
      throw err;
    }
  }
}

// `data` is the client's LocalFinancials blob — its exact shape is
// intentionally NOT modeled here (that would couple this route to every
// field the client ever adds/changes, for a JSON store that's supposed to
// stay flexible). Just bound what a request handler actually needs to be
// safe from: a real email, a real token, and a payload that can't be used
// to exhaust the database with an arbitrarily large row.
const MAX_DATA_JSON_BYTES = 2_000_000; // 2MB — generous for a personal-finance data blob

const pushSchema = z.object({
  email: emailSchema,
  token: tokenSchema,
  strongToken: tokenSchema.optional(), // lib/syncCredentials.ts, here and below; an older app sends none
  // Registered passively on every push once the client has one to send
  // (see client/lib/auth.ts) — this is what /relink checks against later,
  // so a password reset can prove ownership without ever sending the
  // password or recovery code itself. Optional so older clients (or a
  // client mid-upgrade) can still push without it.
  recoveryToken: tokenSchema.optional(),
  // 2.4.38: the syncedAt this client last actually observed (from its own
  // last successful push or pull), used to detect a push that's building on
  // data older than what the server currently holds. Optional so an
  // old/mid-upgrade client that doesn't send it yet isn't rejected outright
  // -- see the push handler's own comment on why a missing value is treated
  // as "unknown," not "conflicting."
  baseSyncedAt: z.string().datetime().optional(),
  // TODO 154: the build the push came from (lib/clientVersion.ts). Optional: apps from before it send none.
  build: buildSchema.optional(),
  // TODO 137 (owner, 2026-12-09, D2's guard): the upload a page sends as it goes away carries no recovery token, so it
  // only ever updates a copy that exists. With none, nothing is created; the app's ordinary upload creates it.
  existingOnly: z.boolean().optional(),
  // Sealed backup keys (docs/plans/sealed-backup-keys.md): this app understands stale_push for older wraps and
  // recovery_code_changed. One that doesn't is told to reload instead.
  knowsWraps: z.boolean().optional(),
  // docs/plans/email-code.md: the ticket the emailed code brought, for a copy that doesn't exist yet; and that this app can
  // ask for one. One that can't is told to reload instead.
  emailTicket: z.string().max(2000).optional(),
  knowsEmailCode: z.boolean().optional(),
  data: z.record(z.string(), z.unknown()).refine( // zod 4 (session 30): the key schema is required
    // .length counts UTF-16 code units, not bytes — a payload heavy in
    // multi-byte UTF-8 characters (e.g. Arabic text in transaction notes,
    // a real scenario for this app's target audience) could sail past the
    // intended 2MB cap while still passing a code-unit-based check.
    (d) => Buffer.byteLength(JSON.stringify(d), "utf8") <= MAX_DATA_JSON_BYTES,
    { message: `data exceeds the ${MAX_DATA_JSON_BYTES}-byte limit` },
  ),
});

// The token comes from the Authorization header, never the URL — push/relink/
// delete already send their token in a POST body, so pull was the one
// exception putting a bearer secret somewhere as log/history-prone as a URL.
// The address follows it out (2.4.165): a URL is written into the hosts'
// request logs, a body is not. See the pull route below for the transition.
const pullEmailSchema = z.object({
  email: emailSchema,
  // Session 34: a client that asks gets "no copy" as 200 { ok: false, notFound: true }, because a browser logs
  // every 404 as a console error. Without it, the 404 below, as before.
  quietMissing: z.boolean().optional(),
  strongToken: tokenSchema.optional(),
});

const relinkSchema = z.object({
  email: emailSchema,
  token: tokenSchema,             // new sync token, derived from the new password
  strongToken: tokenSchema.optional(), // and its strong one
  recoveryToken: tokenSchema,     // new recovery token, derived from the newly-issued recovery code
  oldRecoveryToken: tokenSchema.optional(), // proof of the previous recovery token — required whenever one was already registered
  rewrap: rewrapSchema.optional(), // a sealed copy's new wraps: required when the stored copy is sealed
});

const changePasswordSchema = z.object({
  email: emailSchema,
  token: tokenSchema, // the password being changed: the proof
  strongToken: tokenSchema.optional(),
  newToken: tokenSchema,
  newStrongToken: tokenSchema,
  rewrap: passwordRewrapSchema.optional(), // a sealed copy's new password wrap: required when the stored copy is sealed
});

const recoverySavedSchema = z.object({
  email: emailSchema,
  recoveryToken: tokenSchema, // the new code's, just saved by the person
});

const deleteSchema = z.object({
  email: emailSchema,
  token: tokenSchema,
  strongToken: tokenSchema.optional(),
});

/** An app from before the strong token, on an account that keeps it: told to reload. Not counted: its password isn't wrong. */
function refuseOutdated(req: Request, res: Response, route: "push" | "pull" | "delete" | "change-password", email: string): void {
  logger.warn("sync_denied_outdated_token", { emailRef: emailRef(email), userAgent: req.header("user-agent") ?? null, route });
  res.status(409).json({ code: "client_outdated", reason: "build", error: OUTDATED_BUILD_SENTENCE });
}

class SyncAuthError extends Error {}
class OutdatedTokenError extends Error {}
// 2.4.38: distinct from SyncAuthError -- this is a real conflict (the
// server has moved on since this client last synced), not an auth failure,
// and the client needs to tell the two apart to know whether to pull before
// retrying or just retry.
class SyncConflictError extends Error {}
// TODO 153 (owner, 2026-12-09, F1): the stale refusal's words. They told people to pull, and Pull replaces the
// device's copy; they now point to Merge. The app says the same sentence (lib/syncService.ts,
// STALE_PUSH_MESSAGE; a client test pins the two equal); older apps show these words.
export const STALE_PUSH_SENTENCE = "Your backup has changed since this device last synced. Use Merge to combine the two.";
// TODO 154 (owner, 2026-12-07): the push comes from an app older than the stored copy (the schema floor) or than
// MIN_CLIENT_BUILT_AT (the build floor). Not an auth failure: it doesn't count toward the account's lock.
class OutdatedClientError extends Error {
  constructor(readonly reason: "schema" | "build", readonly storedVersion: number | null, readonly pushedVersion: number) { super(reason); }
}
// TODO 154 (the owner's change 1): the copy changed between this push's read and its write, so the write (conditional
// on the copy being the one that was checked) applied to nothing. Retried: read again, checked again.
class WriteRaceError extends Error {}
// TODO 137 (D2's guard): an existingOnly push found no copy. Nothing is created, and nothing of the copy limit is used.
class NoCopyError extends Error {}
/** Encrypted server backup: a plain copy sent over a sealed one. */
class PlainOverSealedError extends Error {}
/** Sealed backup keys: a first sealed copy made under a recovery code that isn't the registered one. */
class RecoveryCodeChangedError extends Error {}
/** Sealed backup keys: new credentials for a sealed copy came without wraps made for it as it stands. */
class RewrapNeededError extends Error {
  constructor(readonly copy: Record<string, unknown>, readonly syncedAt: Date) { super("rewrap"); }
}

// POST /api/sync/push  — body: { email, data, token, baseSyncedAt? }
router.post("/push", async (req, res, next) => {
  try {
    const { email: normalizedEmail, data, token, strongToken, recoveryToken, baseSyncedAt, build, existingOnly, knowsWraps, emailTicket, knowsEmailCode } = pushSchema.parse(req.body);
    const pushedVersion = pushedSchemaVersion(data);
    if (await refuseIfLocked(req, res, normalizedEmail)) return;
    const tokenHash = hashToKeep({ token, strongToken });
    const recoveryTokenHash = recoveryToken ? hashToken(recoveryToken) : undefined;
    // Computed once and reused in both the create and update branches below —
    // this payload can be up to ~2MB, no reason to re-serialize it twice more.
    const sealedIn = isSealedData(data);
    const pushedJson = JSON.stringify(sealedIn ? withoutPrevious(data) : data);

    // The token check-then-write must be one atomic unit: with two plain
    // await calls, two concurrent pushes to the same not-yet-registered
    // email could both read "no hash yet" before either write lands,
    // letting the second one silently steal the TOFU registration and the
    // first pusher's data. Serializable isolation makes Postgres abort
    // one of two conflicting transactions instead.
    let syncedAt: Date;
    // SEC-05: a new copy's creation is reserved before it's written and given back if it isn't
    // (a refusal, a failed write, or another request creating the row first).
    const client = clientAddress(req); // SEC-04 / R1: the person's address behind our proxy, else the one that connected
    let reservation = null as number | null; // set inside the transaction below
    const confirmed = ticketHolds(emailTicket, normalizedEmail);
    const unconfirmed = !confirmed && (await emailCheck(req).on());
    try {
      syncedAt = await withTransactionRetry(() => prisma.$transaction(async (tx) => {
        const existing = await tx.userSync.findUnique({ where: { email: normalizedEmail } });
        if (!existing && existingOnly) throw new NoCopyError(); // before the copy limit's reservation: nothing used
        if (!existing && unconfirmed) throw new EmailNotConfirmedError();
        if (existing && reservation !== null) { copyCreationLimit(req).release(client, reservation); reservation = null; }
        if (!existing && reservation === null) {
          reservation = copyCreationLimit(req).reserve(client);
          if (reservation === null) throw new CopyLimitError();
        }
        const proof = existing?.authTokenHash ? checkCredentials(existing.authTokenHash, { token, strongToken }) : "right";
        if (proof === "outdated") throw new OutdatedTokenError();
        if (existing && proof === "wrong") {
          logger.warn("push_denied_token_mismatch", { emailRef: emailRef(normalizedEmail), userAgent: req.header("user-agent") ?? null, lastSyncedAt: existing.syncedAt });
          throw new SyncAuthError();
        }
        // Encrypted server backup (owner, 23 Dec 2026): after the token check, before the floors. A device without the
        // backup key yet is told to sign in again, not to update.
        const stored = existing ? storedSealed(existing.dataJson) : null;
        if (stored && !sealedIn) throw new PlainOverSealedError();
        // TODO 154 (owner, 2026-12-07): the floors, after the token check (nothing is said to an unknown caller) and
        // before the stale check (an outdated app is told to reload, not to pull). The build floor first: it holds
        // whatever is stored. A first copy has no schema floor.
        const read = existing ? storedSchemaVersion(existing.dataJson) : null;
        // The owner (2026-12-07, after #52): a copy that can't be read sets no floor, and isn't silent: one line, the event
        // and the time, nothing of the account or the data.
        if (existing && read === null) logger.warn("push_floor_unreadable_copy", {});
        const storedVersion = existing ? (read ?? 0) : null;
        const floor = minClientBuiltAt();
        if (floor !== null && belowBuildFloor(build, floor)) throw new OutdatedClientError("build", storedVersion, pushedVersion);
        if (storedVersion !== null && pushedVersion < storedVersion) throw new OutdatedClientError("schema", storedVersion, pushedVersion);
        // 2.4.38: reject a push that's building on data older than what's
        // currently stored, instead of the previous unconditional
        // last-write-wins upsert -- this is very likely how the server got
        // stuck on a pre-08-19 snapshot in the first place (see 2.4.33's
        // confirmed timeline), well before signInFromSync ever made the
        // staleness visible locally. A MISSING baseSyncedAt is treated as
        // "unknown," not "conflicting" -- an old or mid-upgrade client that
        // doesn't send it yet must keep working exactly as before, not
        // start getting rejected the moment this ships.
        if (existing?.syncedAt && baseSyncedAt && new Date(baseSyncedAt).getTime() < existing.syncedAt.getTime()) {
          logger.warn("push_denied_stale", { emailRef: emailRef(normalizedEmail), userAgent: req.header("user-agent") ?? null, baseSyncedAt, serverSyncedAt: existing.syncedAt });
          throw new SyncConflictError();
        }
        // Sealed backup keys: a push never changes the wraps (only /relink does, with the credentials they answer to), so
        // over a sealed copy it carries the copy's own. A device with older ones merges, which takes the copy's.
        if (stored && !sameWraps(stored, data)) {
          if (!knowsWraps) throw new OutdatedClientError("build", storedVersion, pushedVersion);
          logger.warn("push_denied_old_wraps", { emailRef: emailRef(normalizedEmail), userAgent: req.header("user-agent") ?? null });
          throw new SyncConflictError();
        }
        // A first sealed copy over a readable one opens with the code it was made under, so that code must be the
        // registered one.
        if (existing?.recoveryTokenHash && sealedIn && !stored && recoveryTokenHash !== existing.recoveryTokenHash) {
          if (!knowsWraps) throw new OutdatedClientError("build", storedVersion, pushedVersion);
          logger.warn("push_denied_recovery_code_changed", { emailRef: emailRef(normalizedEmail), userAgent: req.header("user-agent") ?? null });
          throw new RecoveryCodeChangedError();
        }
        // The code before the current one stays good until a push carries the current one: the phone that made it has it.
        const keepPrevious = stored?.previousRecovery && recoveryTokenHash !== existing?.recoveryTokenHash;
        const dataJson = keepPrevious ? JSON.stringify({ ...withoutPrevious(data), previousRecovery: stored?.previousRecovery }) : pushedJson;
        // TODO 154: strictly after the copy it replaces, so the condition below can't match a newer write made in the
        // same millisecond.
        const now = new Date(Math.max(Date.now(), (existing?.syncedAt.getTime() ?? 0) + 1));
        // Preserve an already-registered recoveryTokenHash on every regular
        // push, same trust-on-first-use rule authTokenHash already gets
        // above (mismatch => reject, not silently overwrite). Without the
        // `!existing?.recoveryTokenHash` guard, a second/third device's very
        // first push -- which always carries a freshly-generated recovery
        // token, since signing in from a device with no local account mints
        // its own local DEK envelope + code (see auth.ts signInFromSync) --
        // would silently replace the original device's registered token,
        // quietly invalidating whichever recovery code the user was told to
        // save first for the one server-side flow (/relink) that checks it.
        // TODO 154 (the owner's change 1): the check above and this write are one step. The write applies only while the
        // copy is still the one that was read and checked (the same syncedAt); if another push wrote in between, it
        // applies to nothing and the push is retried, read and checked again. A new copy is a create; another request
        // creating it first fails on the unique email, and is retried the same way.
        if (existing) {
          const { count } = await tx.userSync.updateMany({
            where: { email: normalizedEmail, syncedAt: existing.syncedAt },
            data: { dataJson, syncedAt: now, authTokenHash: tokenHash, ...(recoveryTokenHash && !existing.recoveryTokenHash ? { recoveryTokenHash } : {}) },
          });
          if (count !== 1) throw new WriteRaceError();
        } else {
          try {
            await tx.userSync.create({ data: { email: normalizedEmail, dataJson, authTokenHash: tokenHash, recoveryTokenHash, syncedAt: now } });
          } catch (err) {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new WriteRaceError();
            throw err;
          }
        }
        return now;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
    } catch (err) {
      if (reservation !== null) { copyCreationLimit(req).release(client, reservation); reservation = null; }
      // TODO 137: the quiet "no copy" answer the pull gives (200, so a browser logs no error). It says no more than the
      // pull already says to any caller.
      if (err instanceof NoCopyError) return res.json({ ok: false, notFound: true });
      if (err instanceof OutdatedTokenError) return refuseOutdated(req, res, "push", normalizedEmail);
      if (err instanceof EmailNotConfirmedError) {
        logger.info("push_denied_email_not_confirmed", { emailRef: emailRef(normalizedEmail), userAgent: req.header("user-agent") ?? null, appKnows: knowsEmailCode === true });
        if (!knowsEmailCode) return res.status(409).json({ code: "client_outdated", reason: "build", error: OUTDATED_BUILD_SENTENCE });
        return res.status(409).json({ code: "email_not_confirmed", error: EMAIL_NOT_CONFIRMED_SENTENCE });
      }
      if (err instanceof PlainOverSealedError) {
        logger.warn("push_denied_plain_over_sealed", { emailRef: emailRef(normalizedEmail), userAgent: req.header("user-agent") ?? null });
        return res.status(409).json({ code: "sealed_copy", error: SEALED_COPY_SENTENCE });
      }
      if (err instanceof RecoveryCodeChangedError) return res.status(409).json({ code: "recovery_code_changed", error: STALE_PUSH_SENTENCE });
      if (err instanceof CopyLimitError) {
        logger.warn("push_denied_copy_limit", { emailRef: emailRef(normalizedEmail), userAgent: req.header("user-agent") ?? null });
        return res.status(429).json({ error: COPY_LIMIT_SENTENCE });
      }
      if (err instanceof OutdatedClientError) {
        // The owner's change 2: the two versions, the build and the time (the logger's ts); nothing that names the
        // account, nothing of the pushed data.
        const fields = { storedVersion: err.storedVersion, pushedVersion: err.pushedVersion, build: build ?? null };
        if (err.reason === "build") logger.warn("push_denied_outdated_build", fields);
        else logger.warn("push_denied_outdated_schema", fields);
        return res.status(409).json({ code: "client_outdated", reason: err.reason, error: err.reason === "build" ? OUTDATED_BUILD_SENTENCE : OUTDATED_SCHEMA_SENTENCE });
      }
      // Still racing after the retries: the same answer as a write conflict, try again.
      if (err instanceof WriteRaceError) return res.status(409).json({ error: "Sync is busy. Please try again." });
      if (err instanceof SyncAuthError) {
        await accountLimit(req).fail(normalizedEmail, clientAddress(req));
        return res.status(401).json({ error: "Invalid sync credentials for this account.", code: "credentials_refused" });
      }
      // Distinct `code` from the P2034 case just below -- both are 409s,
      // but only one of them means "retry now," so the client needs to be
      // able to tell them apart (see syncService.ts's pushToServer).
      if (err instanceof SyncConflictError) {
        return res.status(409).json({ code: "stale_push", error: STALE_PUSH_SENTENCE });
      }
      // P2034 = write conflict / deadlock from the isolation level above —
      // the losing side of a genuine race. Safe to ask the client to retry.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034") {
        return res.status(409).json({ error: "Sync is busy. Please try again." });
      }
      throw err;
    }

    await accountLimit(req).succeed(normalizedEmail, clientAddress(req));
    if (confirmed) await emailCheck(req).remember(normalizedEmail);

    // 2.4.132 step 1 -- the analytics warehouse is no longer written.
    //
    // What stood here was a fire-and-forget normalizeToTables() whose
    // rejection went to a log line while this handler had already answered
    // `ok: true`. 2.4.131 measured the result: 9 accounts have a user_sync
    // row and no warehouse row, in four time-correlated windows -- a
    // success response returned for a write that did not happen.
    //
    // Removed rather than repaired because the warehouse has no reader:
    // the only findUnique against dim_user in this server is inside
    // deleteAllDataForEmail, i.e. its sole reader is the function that
    // deletes it. Nothing on the roadmap would consume it either -- F4 and
    // F5 are both single-user and the client already holds the whole
    // dataset, so building them here would mean a second derivation engine
    // that has to agree with computeDashboard forever (2.4.132).
    //
    // deleteAllDataForEmail is deliberately KEPT (see DELETE below). The
    // tables stop growing; they do not stop being cleaned up.

    res.json({ ok: true, syncedAt: syncedAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

// POST /api/sync/pull — body: { email }, token as `Authorization: Bearer` —
// returns latest saved data.
//
// 2.4.165 B: the address is in the body, not the URL, because a query string
// is written into the hosts' request logs (Render's "Requested URL", Vercel's
// "Search Params") and a body is not. The old GET ?email= form was accepted
// alongside this until the client had switched, and is now gone (step 3). An
// address in a POST's URL is never read: a client that put it there is
// refused, not served.
const pull: RequestHandler = async (req, res, next) => {
  try {
    const { email, quietMissing, strongToken } = pullEmailSchema.parse(req.body);
    const auth = req.header("authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    tokenSchema.parse(token);
    if (await refuseIfLocked(req, res, email)) return;
    // Metadata only — never the token/password or anything derived from
    // them. This is currently the ONLY place a failed sign-in-on-new-device
    // attempt leaves any trace at all; without it, diagnosing a real report
    // of "wrong password" from a specific device is pure guesswork. The
    // account is named by its keyed reference, not its address (2.4.165).
    const meta = { emailRef: emailRef(email), userAgent: req.header("user-agent") ?? null };

    const record = await prisma.userSync.findUnique({ where: { email } });
    if (!record) {
      logger.warn("pull_denied_no_record", meta);
      if (quietMissing) return res.json({ ok: false, notFound: true });
      return res.status(404).json({ error: "No sync data found for this account." });
    }
    if (!record.authTokenHash) {
      logger.warn("pull_denied_no_token_registered", meta);
      return res.status(401).json({ error: "This account has no sync credentials registered yet. Push from an updated client first." });
    }
    const proof = checkCredentials(record.authTokenHash, { token, strongToken });
    if (proof === "outdated") return refuseOutdated(req, res, "pull", email);
    if (proof === "wrong") {
      logger.warn("pull_denied_token_mismatch", { ...meta, tokenLength: token.length, lastSyncedAt: record.syncedAt });
      await accountLimit(req).fail(email, clientAddress(req));
      return res.status(401).json({ error: "Invalid sync credentials for this account.", code: "credentials_refused" });
    }

    // Lets a new-device sign-in (signInFromSync) know this account already
    // has a recovery code registered elsewhere, so it can skip surfacing
    // the fresh one it must still generate locally -- otherwise every new
    // device shows a "save your recovery code" modal forever, not just once.
    await accountLimit(req).succeed(email, clientAddress(req));
    const emailConfirmed = await emailCheck(req).remembered(email);
    res.json({ ok: true, data: withoutPrevious(JSON.parse(record.dataJson)), syncedAt: record.syncedAt, hasRecoveryCode: !!record.recoveryTokenHash, ...(emailConfirmed === null ? {} : { emailConfirmed }) });
  } catch (err) {
    next(err);
  }
};
router.post("/pull", pull);

// POST /api/sync/relink — body: { email, token, recoveryToken, oldRecoveryToken? }
// Called after a password reset (client/lib/auth.ts recoverAccount), which
// changes the sync token push/pull check against. Proves ownership via the
// PREVIOUS recovery token instead — the old recovery code is exactly what
// recoverAccount already required the user to type in, so this lets a
// legitimate password reset keep working without ever sending the password
// or recovery code itself to the server.
router.post("/relink", async (req, res, next) => {
  try {
    const { email, token, strongToken, recoveryToken, oldRecoveryToken, rewrap } = relinkSchema.parse(req.body);
    const tokenHash = hashToKeep({ token, strongToken });
    const recoveryTokenHash = hashToken(recoveryToken);
    const meta = { emailRef: emailRef(email), userAgent: req.header("user-agent") ?? null };
    if (await refuseIfLocked(req, res, email)) return;
    let guessed = false; // a wrong old recovery code counts; a row with none on file doesn't

    try {
      await withTransactionRetry(() => prisma.$transaction(async (tx) => {
        const existing = await tx.userSync.findUnique({ where: { email } });

        if (!existing || (!existing.authTokenHash && !existing.recoveryTokenHash)) {
          // DD-14: nothing registered, so there is nothing to relink and nothing to prove. Nothing is written: push is
          // the one way a copy is first registered (under the copy limit). Not a guess: it doesn't count.
          logger.info("relink_denied_no_copy", { ...meta, hadExistingRow: !!existing });
          throw new NoCopyError();
        }

        if (!existing.recoveryTokenHash) {
          // Synced before this feature existed — no recovery proof on file to
          // check against. Refuse rather than let anyone who merely knows *a*
          // recovery code silently take over an already-claimed sync slot.
          logger.warn("relink_denied_no_recovery_token_registered", meta);
          throw new SyncAuthError();
        }

        // Sealed backup keys (docs/plans/sealed-backup-keys.md): the code before the current one proves it too, until the
        // current one is saved, so a change whose answer was lost can be made again with the code the person holds.
        const stored = storedSealed(existing.dataJson);
        const previous = stored?.previousRecovery;
        const proof = oldRecoveryToken ? hashToken(oldRecoveryToken) : null;
        const byCurrent = proof !== null && hashesEqual(proof, existing.recoveryTokenHash);
        if (proof === null || !(byCurrent || (previous && hashesEqual(proof, previous.tokenHash)))) {
          logger.warn("relink_denied_old_recovery_token_mismatch", { ...meta, hadOldRecoveryToken: !!oldRecoveryToken });
          guessed = true;
          throw new SyncAuthError();
        }

        // A sealed copy's wraps change in the same write as the credentials, or nothing does: without wraps made for the
        // copy as it stands, it goes back with the wrap the proven code opens, to be wrapped again.
        let resealed: { dataJson: string } | undefined;
        if (stored) {
          const provenWrap = byCurrent ? stored.wraps?.recovery : previous?.wrap;
          if (!rewrap || new Date(rewrap.copySyncedAt).getTime() !== existing.syncedAt.getTime()) {
            throw new RewrapNeededError({ ...withoutPrevious(stored), wraps: { ...stored.wraps, recovery: provenWrap } }, existing.syncedAt);
          }
          const next: StoredSealed = { ...stored, wraps: rewrap.wraps, previousRecovery: { tokenHash: proof, wrap: provenWrap } };
          resealed = { dataJson: JSON.stringify(next) };
        }

        logger.info("relink_succeeded", meta);
        await tx.userSync.update({
          where: { email },
          data: { authTokenHash: tokenHash, recoveryTokenHash, ...resealed },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
    } catch (err) {
      // DD-14: the app tells a wrong code on this device from "no backup" by this code.
      if (err instanceof NoCopyError) return res.status(404).json({ code: "no_copy", error: "No backup found for this account." });
      // The error is for an app that doesn't know this step; the others read the code.
      if (err instanceof RewrapNeededError) return res.status(409).json({ code: "rewrap_needed", data: err.copy, syncedAt: err.syncedAt, error: OLD_APP_REWRAP_SENTENCE });
      if (err instanceof SyncAuthError) {
        if (guessed) await accountLimit(req).fail(email, clientAddress(req));
        return res.status(401).json({ error: "Could not verify ownership of this account's sync data." });
      }
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034") {
        return res.status(409).json({ error: "Sync is busy. Please try again." });
      }
      throw err;
    }

    await accountLimit(req).succeed(email, clientAddress(req));
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/sync/change-password — body: { email, token, strongToken, newToken, newStrongToken, rewrap? }
// docs/plans/change-password.md: a new password, proven by the one before it. The recovery code and its wrap stay. A
// sealed copy's password wrap changes in the same write, or nothing does. An answer that was lost is asked for again with
// the same request, which finds the change made.
router.post("/change-password", async (req, res, next) => {
  try {
    const { email, token, strongToken, newToken, newStrongToken, rewrap } = changePasswordSchema.parse(req.body);
    const meta = { emailRef: emailRef(email), userAgent: req.header("user-agent") ?? null };
    if (await refuseIfLocked(req, res, email)) return;
    const changed = { token: newToken, strongToken: newStrongToken };
    let already = false;
    try {
      already = await withTransactionRetry(() => prisma.$transaction(async (tx) => {
        const existing = await tx.userSync.findUnique({ where: { email } });
        if (!existing?.authTokenHash) throw new NoCopyError();
        if (checkCredentials(existing.authTokenHash, changed) === "right") return true;
        const proof = checkCredentials(existing.authTokenHash, { token, strongToken });
        if (proof === "outdated") throw new OutdatedTokenError();
        if (proof === "wrong") throw new SyncAuthError();
        const stored = storedSealed(existing.dataJson);
        if (stored && (!rewrap || new Date(rewrap.copySyncedAt).getTime() !== existing.syncedAt.getTime())) {
          throw new RewrapNeededError(withoutPrevious(stored), existing.syncedAt);
        }
        const resealed = stored && rewrap ? { dataJson: JSON.stringify({ ...stored, wraps: { ...stored.wraps, password: rewrap.password } }) } : {};
        await tx.userSync.update({ where: { email }, data: { authTokenHash: hashToKeep(changed), ...resealed } });
        return false;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
    } catch (err) {
      if (err instanceof NoCopyError) return res.status(404).json({ code: "no_copy", error: "No backup found for this account." });
      if (err instanceof OutdatedTokenError) return refuseOutdated(req, res, "change-password", email);
      if (err instanceof RewrapNeededError) return res.status(409).json({ code: "rewrap_needed", data: err.copy, syncedAt: err.syncedAt, error: OLD_APP_REWRAP_SENTENCE });
      if (err instanceof SyncAuthError) {
        logger.warn("change_password_denied_token_mismatch", meta);
        await accountLimit(req).fail(email, clientAddress(req));
        return res.status(401).json({ error: "Invalid sync credentials for this account.", code: "credentials_refused" });
      }
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034") {
        return res.status(409).json({ error: "Sync is busy. Please try again." });
      }
      throw err;
    }
    logger.info("change_password_succeeded", { ...meta, already });
    await accountLimit(req).succeed(email, clientAddress(req));
    res.json({ ok: true, ...(already ? { already } : {}) });
  } catch (err) {
    next(err);
  }
});

// POST /api/sync/recovery-saved — body: { email, recoveryToken }
// Sealed backup keys: the person has saved the new recovery code, so the one before it ends. Proved by the new code's
// token. A copy with nothing kept is a no-op.
router.post("/recovery-saved", async (req, res, next) => {
  try {
    const { email, recoveryToken } = recoverySavedSchema.parse(req.body);
    if (await refuseIfLocked(req, res, email)) return;
    const ok = await withTransactionRetry(() => prisma.$transaction(async (tx) => {
      const existing = await tx.userSync.findUnique({ where: { email } });
      const stored = existing ? storedSealed(existing.dataJson) : null;
      if (!stored) return true;
      if (!existing?.recoveryTokenHash || !hashesEqual(existing.recoveryTokenHash, hashToken(recoveryToken))) return false;
      if (stored.previousRecovery) await tx.userSync.update({ where: { email }, data: { dataJson: JSON.stringify(withoutPrevious(stored)) } });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
    if (!ok) {
      logger.warn("recovery_saved_denied_token_mismatch", { emailRef: emailRef(email), userAgent: req.header("user-agent") ?? null });
      await accountLimit(req).fail(email, clientAddress(req));
      return res.status(401).json({ error: "Could not verify ownership of this account's sync data." });
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/sync — body: { email, token }
// Called when a user deletes their account (client/lib/auth.ts deleteAccount)
// so a synced backup doesn't outlive the account that created it. Removes
// the user_sync row plus everything normalizeToTables ever wrote into the
// analytics warehouse for that email. Nothing writes that warehouse any
// more (2.4.132 step 1), but this cleanup is KEPT: the privacy page
// promises deletion removes "that backup copy (and anything derived from
// it)", and the derived rows are still there. A no-op (still 200) if this
// account never actually synced — nothing to delete either way.
router.delete("/", async (req, res, next) => {
  try {
    const { email, token, strongToken } = deleteSchema.parse(req.body);
    // Metadata only, matching the same pattern already on /pull/relink —
    // this was the one auth-denial path on this route with zero trace.
    const meta = { emailRef: emailRef(email), userAgent: req.header("user-agent") ?? null };
    if (await refuseIfLocked(req, res, email)) return;

    const record = await prisma.userSync.findUnique({ where: { email } });
    if (!record) {
      // Nothing to verify a token against — treat as the documented no-op
      // rather than deleting any warehouse data. The ORIGINAL reason was a
      // race (normalizeToTables finishing after the UserSync row was gone);
      // that race is now impossible, since nothing writes the warehouse
      // (2.4.132 step 1). The SECURITY reason is unchanged and is what
      // keeps this branch: wiping warehouse rows here with zero proof of
      // ownership would let anyone delete another account's derived data
      // just by submitting their email with any token at all.
      //
      // Consequence, measured in 2.4.131 and NOT fixed here: 15 dim_user
      // rows have no user_sync row and are therefore unreachable through
      // this route entirely — it returns before ever calling the cleanup.
      // Stopping the writes means no NEW ones can appear by that race; the
      // existing 15 still need a decision (2.4.132 steps 2-3, held).
      return res.json({ ok: true });
    }
    // Mirror /pull's check exactly: a falsy authTokenHash must REFUSE the
    // request, not skip it. `record.authTokenHash && ...` short-circuits
    // to false (allowing the delete through with zero proof of ownership)
    // whenever authTokenHash is null — the opposite of what's intended.
    if (!record.authTokenHash) {
      logger.warn("delete_denied_no_token_registered", meta);
      return res.status(401).json({ error: "This account has no sync credentials registered yet. Nothing to verify against." });
    }
    const proof = checkCredentials(record.authTokenHash, { token, strongToken });
    if (proof === "outdated") return refuseOutdated(req, res, "delete", email);
    if (proof === "wrong") {
      logger.warn("delete_denied_token_mismatch", meta);
      await accountLimit(req).fail(email, clientAddress(req));
      return res.status(401).json({ error: "Invalid sync credentials for this account." });
    }

    try {
      await prisma.userSync.delete({ where: { email } });
    } catch (err) {
      // P2025 = "record to delete does not exist" — a concurrent duplicate
      // delete request (double-click, client retry after a slow response)
      // already removed it between the findUnique above and this call. The
      // end state either request wanted is already true, so this is a
      // success, not an error.
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025")) throw err;
    }

    await accountLimit(req).forget(email);
    await emailCheck(req).forget(email);
    await deleteAllDataForEmail(email);

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
