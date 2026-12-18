import { createHash } from "crypto";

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
 * In memory, one per app (app.locals), keyed by hashes, never an address or an email. One Render instance today,
 * so one count; a restart clears the counts and the known addresses. Bounded: past MAX_ENTRIES the
 * longest-untouched entry is dropped, in each map.
 */
const FREE_FAILURES = 5;
const LOCK_MINUTES = [1, 2, 4, 8, 15];
const FORGET_AFTER_MS = 24 * 60 * 60 * 1000;
export const KNOWN_FOR_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 10_000;

type Entry = { failures: number; lastFailureAt: number; lockedUntil: number };

export interface AccountLimit {
  /** Milliseconds left on the lock this client meets for this account; 0 when it meets none. */
  lockedFor(email: string, client: string, now?: number): number;
  /** A wrong credential for this account, from this client. */
  fail(email: string, client: string, now?: number): void;
  /** A right one: this client is known for the account, and its count starts again. */
  succeed(email: string, client: string, now?: number): void;
  /** The hashed keys held (for tests: never an address). */
  keys(): IterableIterator<string>;
}

function touch<V>(map: Map<string, V>, k: string, v: V): void {
  map.delete(k);
  map.set(k, v); // most recently touched last
  if (map.size > MAX_ENTRIES) map.delete(map.keys().next().value as string);
}

function failed(prev: Entry | undefined, now: number): Entry {
  const e = prev && now - prev.lastFailureAt <= FORGET_AFTER_MS ? prev : { failures: 0, lastFailureAt: now, lockedUntil: 0 };
  e.failures += 1;
  e.lastFailureAt = now;
  if (e.failures > FREE_FAILURES) {
    const step = Math.min(e.failures - FREE_FAILURES, LOCK_MINUTES.length) - 1;
    e.lockedUntil = now + LOCK_MINUTES[step] * 60_000;
  }
  return e;
}

const left = (e: Entry | undefined, now: number) => (e && e.lockedUntil > now ? e.lockedUntil - now : 0);

export function createAccountLimit(): AccountLimit {
  const accounts = new Map<string, Entry>();
  const pairs = new Map<string, Entry>();
  const known = new Map<string, number>(); // account + client -> last good sign-in
  const accountKey = (email: string) => createHash("sha256").update("essa-account-limit:" + email).digest("hex");
  const pairKey = (email: string, client: string) =>
    createHash("sha256").update("essa-account-client:" + email + "\n" + client).digest("hex");
  const isKnown = (k: string, now: number) => {
    const t = known.get(k);
    return t !== undefined && now - t <= KNOWN_FOR_MS;
  };
  return {
    lockedFor(email, client, now = Date.now()) {
      const pk = pairKey(email, client);
      if (isKnown(pk, now)) return left(pairs.get(pk), now);
      return Math.max(left(accounts.get(accountKey(email)), now), left(pairs.get(pk), now));
    },
    fail(email, client, now = Date.now()) {
      const ak = accountKey(email), pk = pairKey(email, client);
      touch(accounts, ak, failed(accounts.get(ak), now));
      touch(pairs, pk, failed(pairs.get(pk), now));
    },
    succeed(email, client, now = Date.now()) {
      const ak = accountKey(email), pk = pairKey(email, client);
      pairs.delete(pk);
      if (!left(accounts.get(ak), now)) accounts.delete(ak);
      touch(known, pk, now);
    },
    keys: function* () { yield* accounts.keys(); yield* pairs.keys(); yield* known.keys(); },
  };
}

/** The sentence a locked account sees (approved by the owner, session 26). */
export function lockedSentence(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return `Too many failed attempts for this account. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}
