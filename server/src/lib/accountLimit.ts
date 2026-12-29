import { createHash } from "crypto";
import { logger } from "./logger";

/**
 * SEC-07 (owner, session 25, item 4b; merged in session 28): a per-account limit on wrong
 * credentials, with backoff. The sync limiter counts per client (IP); a
 * guesser spread across many addresses had no ceiling on one account.
 *
 * Five failures are free. From the sixth, each failure locks the account's
 * credential checks for 1, 2, 4, 8, then 15 minutes (the cap). While locked,
 * a request is refused before any comparison, the right credential too, so a
 * guess made during a lock learns nothing; such a request isn't counted. A
 * count is forgotten 24 hours after its last failure.
 *
 * Known addresses (owner, 18 Dec 2026, "Recent sign-ins through"): a client address that gave this account the
 * right credentials in the last 30 days gets through the account's lock, so a stranger who knows the email can't
 * keep its owner out. Such an address is held only by its own wrong tries, counted the same way. Every other
 * address meets the account's lock. A success clears the address's own count, and the account's count only when
 * the account isn't locked, so the owner signing in doesn't hand a guesser fresh tries.
 *
 * Kept in the database too (lib/signInGuard.ts; docs/plans/lock-kept.md), so a restart keeps the counts, the locks and
 * the known addresses. Memory answers, and each key is read from the store once, the first time it's asked about. A
 * store that fails, or whose table isn't there yet, is left alone for a minute: the limit goes on in memory, and a
 * sign-in never fails because of it. One Render instance today, so one count. Keyed by hashes, never an address or an
 * email. Bounded: past MAX_ENTRIES the longest-untouched entry is dropped from memory, in each map.
 */
const FREE_FAILURES = 5;
const LOCK_MINUTES = [1, 2, 4, 8, 15];
const FORGET_AFTER_MS = 24 * 60 * 60 * 1000;
export const KNOWN_FOR_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 10_000;

const DAY_MS = 24 * 60 * 60 * 1000;
const STORE_REST_MS = 60_000;

/** One key's record: an account's, or one client address's for an account. Times in milliseconds; 0 is never. */
export type GuardEntry = { failures: number; lastFailureAt: number; lockedUntil: number; knownAt: number };
/** Where the records outlive a restart. A key is the account's hash, or that, a dot and a client address's hash. */
export interface GuardStore {
  load(keys: string[]): Promise<Map<string, GuardEntry>>;
  save(key: string, entry: GuardEntry): Promise<void>;
  /** An account's record and those of its client addresses. */
  remove(account: string): Promise<void>;
  /** Drops what no longer says anything. */
  tidy(now: number): Promise<void>;
}

export interface AccountLimit {
  /** Milliseconds left on the lock this client meets for this account; 0 when it meets none. */
  lockedFor(email: string, client: string, now?: number): Promise<number>;
  /** A wrong credential for this account, from this client. */
  fail(email: string, client: string, now?: number): Promise<void>;
  /** A right one: this client is known for the account, and its count starts again. */
  succeed(email: string, client: string, now?: number): Promise<void>;
  /** The account was deleted: nothing is kept about it. */
  forget(email: string): Promise<void>;
  /** The hashed keys held (for tests: never an address). */
  keys(): IterableIterator<string>;
}

function touch<V>(map: Map<string, V>, k: string, v: V): void {
  map.delete(k);
  map.set(k, v); // most recently touched last
  if (map.size > MAX_ENTRIES) map.delete(map.keys().next().value as string);
}

const NOTHING: GuardEntry = { failures: 0, lastFailureAt: 0, lockedUntil: 0, knownAt: 0 };

function failed(prev: GuardEntry, now: number): GuardEntry {
  const failures = (now - prev.lastFailureAt <= FORGET_AFTER_MS ? prev.failures : 0) + 1;
  const step = Math.min(failures - FREE_FAILURES, LOCK_MINUTES.length) - 1;
  return { ...prev, failures, lastFailureAt: now, lockedUntil: step >= 0 ? now + LOCK_MINUTES[step] * 60_000 : prev.lockedUntil };
}

const left = (e: GuardEntry, now: number) => Math.max(0, e.lockedUntil - now);
const isKnown = (e: GuardEntry, now: number) => e.knownAt > 0 && now - e.knownAt <= KNOWN_FOR_MS;

export function createAccountLimit(store?: GuardStore): AccountLimit {
  // An entry here has been read from the store, or can't be: NOTHING is a key with no record.
  const accounts = new Map<string, GuardEntry>();
  const pairs = new Map<string, GuardEntry>();
  const accountKey = (email: string) => createHash("sha256").update("essa-account-limit:" + email).digest("hex");
  const pairKey = (email: string, client: string) =>
    accountKey(email) + "." + createHash("sha256").update("essa-account-client:" + email + "\n" + client).digest("hex");

  let restUntil = 0;
  let tidiedAt = 0;
  /** The store's part of a step. Whatever goes wrong there stays there. */
  async function withStore(work: (s: GuardStore) => Promise<void>): Promise<void> {
    if (!store || Date.now() < restUntil) return;
    try { await work(store); }
    catch (err) {
      restUntil = Date.now() + STORE_REST_MS;
      logger.warn("sign_in_guard_unavailable", { code: (err as { code?: unknown } | null)?.code ?? null });
    }
  }
  // One at a time, each writing the record as it is by then, so two tries together can't leave the lower count.
  let writing: Promise<void> = Promise.resolve();
  const save = (map: Map<string, GuardEntry>, key: string) => {
    writing = writing.then(() => withStore((s) => s.save(key, map.get(key) ?? NOTHING)));
    return writing;
  };

  async function read(email: string, client: string): Promise<{ ak: string; pk: string }> {
    const ak = accountKey(email), pk = pairKey(email, client);
    const missing = [...(accounts.has(ak) ? [] : [ak]), ...(pairs.has(pk) ? [] : [pk])];
    if (missing.length === 0) return { ak, pk };
    await withStore(async (s) => {
      const found = await s.load(missing);
      // Not over a try counted here while it was being read.
      if (!accounts.has(ak)) touch(accounts, ak, found.get(ak) ?? NOTHING);
      if (!pairs.has(pk)) touch(pairs, pk, found.get(pk) ?? NOTHING);
    });
    return { ak, pk };
  }

  return {
    async lockedFor(email, client, now = Date.now()) {
      const { ak, pk } = await read(email, client);
      const account = accounts.get(ak) ?? NOTHING, pair = pairs.get(pk) ?? NOTHING;
      return isKnown(pair, now) ? left(pair, now) : Math.max(left(account, now), left(pair, now));
    },
    async fail(email, client, now = Date.now()) {
      const { ak, pk } = await read(email, client);
      touch(accounts, ak, failed(accounts.get(ak) ?? NOTHING, now));
      touch(pairs, pk, failed(pairs.get(pk) ?? NOTHING, now));
      await Promise.all([save(accounts, ak), save(pairs, pk)]);
    },
    async succeed(email, client, now = Date.now()) {
      const { ak, pk } = await read(email, client);
      const account = accounts.get(ak) ?? NOTHING, pair = pairs.get(pk) ?? NOTHING;
      const writes: Promise<void>[] = [];
      // Noted once a day, not at every upload.
      if (pair.failures > 0 || now - pair.knownAt > DAY_MS) {
        touch(pairs, pk, { ...NOTHING, knownAt: now });
        writes.push(save(pairs, pk));
      } else touch(pairs, pk, pair);
      if (account.failures > 0 && !left(account, now)) {
        touch(accounts, ak, NOTHING);
        writes.push(save(accounts, ak));
      }
      if (now - tidiedAt > DAY_MS) {
        tidiedAt = now;
        writes.push(withStore((s) => s.tidy(now)));
      }
      await Promise.all(writes);
    },
    async forget(email) {
      const ak = accountKey(email);
      accounts.delete(ak);
      for (const k of [...pairs.keys()]) if (k.startsWith(ak)) pairs.delete(k);
      await (writing = writing.then(() => withStore((s) => s.remove(ak))));
    },
    keys: function* () { yield* accounts.keys(); yield* pairs.keys(); },
  };
}

/** The sentence a locked account sees (approved by the owner, session 26). */
export function lockedSentence(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return `Too many failed attempts for this account. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}
