/**
 * An in-memory stand-in for the ONE Prisma client the routes use
 * (src/lib/prisma.ts), implementing exactly the calls they make and nothing
 * else (audit 2.4.156, isolation layer 2). A call the fake does not
 * implement throws, so a route that grows a new query fails its test rather
 * than silently getting `undefined`.
 *
 * Every write is recorded in `writes`, so a test can assert that a refused
 * request wrote NOTHING -- the half of each promise a status code alone
 * cannot show.
 *
 * WHAT THIS CANNOT REPRODUCE (2.4.116), and so no test here claims to:
 * Serializable isolation and its conflicts (P2034) and the P2028 retry;
 * two concurrent requests racing on the unique email; real foreign keys
 * between warehouse tables; database collation. `$transaction` here runs
 * the callback against the same store, one request at a time.
 */
import { Prisma } from "@prisma/client";

/**
 * The standing constraint, enforced in the fixture layer too: no test may
 * use an address on a protected domain, so no test is ever written against
 * something shaped like a real account. Same lists as
 * server/scripts/purge-example-invalid.mjs (PROTECTED_DOMAINS and
 * PROTECTED_LABELS) -- the owner's constraint, guarded in code there first.
 */
export const PROTECTED_DOMAINS = ["hotmail.com", "outlook.com", "gmail.com", "googlemail.com", "live.com", "msn.com"];
export const PROTECTED_LABELS = ["hotmail.", "outlook.", "gmail.", "googlemail.", "live.", "msn."];
function refuseProtected(email: string): void {
  const domain = String(email).toLowerCase().split("@").pop() ?? "";
  if (PROTECTED_DOMAINS.includes(domain) || PROTECTED_LABELS.some((l) => domain.startsWith(l))) {
    throw new Error(`fakePrisma: refusing a protected-domain address in a test fixture (${domain})`);
  }
}

export interface UserSyncRow {
  id: number;
  email: string;
  dataJson: string;
  authTokenHash: string | null;
  recoveryTokenHash: string | null;
  syncedAt: Date;
}
export interface SignInGuardRow { key: string; failures: number; lastFailureAt: Date | null; lockedUntil: Date | null; knownAt: Date | null; updatedAt: Date }
export interface EmailCheckRow { key: string; sent: number; sentSince: Date | null; lastSentAt: Date | null; codeId: string | null; codeExpiresAt: Date | null; tries: number; confirmedAt: Date | null; updatedAt: Date }
type EmailCheckWhere = { key?: string; updatedAt?: Date | { lt: Date }; sent?: { gt: number }; codeId?: { not: null }; codeExpiresAt?: { gt: Date }; tries?: { lt: number }; confirmedAt?: null };
type EmailCheckData = Partial<Omit<EmailCheckRow, "sent" | "tries">> & { sent?: number | { decrement: number }; tries?: number | { increment: number } };
export interface Write { op: string; table: string; key: string | number }

const WAREHOUSE = ["factTransaction", "factMonthlySnapshot", "goal", "debt", "budget", "dimAccount"] as const;
type WarehouseTable = (typeof WAREHOUSE)[number];

function emailCheckMatches(r: EmailCheckRow, w: EmailCheckWhere): boolean {
  return (w.key === undefined || r.key === w.key)
    && (w.updatedAt === undefined || (w.updatedAt instanceof Date ? r.updatedAt.getTime() === w.updatedAt.getTime() : r.updatedAt < w.updatedAt.lt))
    && (w.sent === undefined || r.sent > w.sent.gt)
    && (w.codeId === undefined || r.codeId !== null)
    && (w.codeExpiresAt === undefined || (r.codeExpiresAt !== null && r.codeExpiresAt > w.codeExpiresAt.gt))
    && (w.tries === undefined || r.tries < w.tries.lt)
    && (w.confirmedAt === undefined || r.confirmedAt === null);
}

class Store {
  userSync = new Map<string, UserSyncRow>();
  users = new Map<string, { id: number; email: string }>();
  warehouse: Record<WarehouseTable, { userId: number }[]> = {
    factTransaction: [], factMonthlySnapshot: [], goal: [], debt: [], budget: [], dimAccount: [],
  };
  /** docs/plans/lock-kept.md. Not in `writes`: a refused try is noted there, and nothing else may be written for it. */
  signInGuard = new Map<string, SignInGuardRow>();
  /** The table isn't there yet (P2021), or the database fails. */
  signInGuardFails: Error | null = null;
  /** docs/plans/arabic.md, part 3b: by language and English sentence. */
  changedWords = new Map<string, { language: string; english: string; line: string }>();
  changedWordsFails: Error | null = null;
  changedWordsReads = 0;
  /** docs/plans/email-code.md. Not in `writes`, as above. */
  emailCheck = new Map<string, EmailCheckRow>();
  /** The table isn't there yet (P2021), or the database fails. */
  emailCheckFails: Error | null = null;
  writes: Write[] = [];
  private nextId = 1;
  /** TODO 154: requests held between their read and their write (holdNextRead). */
  holds = new Map<string, { arrived: () => void; gate: Promise<void> }>();

  reset() {
    this.userSync.clear(); this.users.clear(); this.signInGuard.clear(); this.signInGuardFails = null;
    this.changedWords.clear(); this.changedWordsFails = null; this.changedWordsReads = 0;
    this.emailCheck.clear(); this.emailCheckFails = null;
    for (const t of WAREHOUSE) this.warehouse[t] = [];
    this.writes = []; this.nextId = 1; this.holds.clear();
  }

  /**
   * TODO 154, for a race: the next read of this email's copy is taken, then held until `release()`. `reached` settles
   * once it has been read, so the test can let another request write in between.
   */
  holdNextRead(email: string): { reached: Promise<void>; release: () => void } {
    let arrived!: () => void, release!: () => void;
    const reached = new Promise<void>((r) => { arrived = r; });
    const gate = new Promise<void>((r) => { release = r; });
    this.holds.set(email, { arrived, gate });
    return { reached, release };
  }

  /** Test setup: seed a row WITHOUT recording a write. */
  seedUserSync(row: Partial<UserSyncRow> & { email: string }): UserSyncRow {
    refuseProtected(row.email);
    const full: UserSyncRow = {
      id: this.nextId++, dataJson: "{}", authTokenHash: null, recoveryTokenHash: null,
      syncedAt: new Date("2026-09-20T08:00:00.000Z"), ...row,
    };
    this.userSync.set(full.email, full);
    return full;
  }
  /** Test setup: seed a warehouse user and N rows in each derived table. */
  seedWarehouse(email: string, rowsPerTable = 2): number {
    refuseProtected(email);
    const id = this.nextId++;
    this.users.set(email, { id, email });
    for (const t of WAREHOUSE) for (let i = 0; i < rowsPerTable; i++) this.warehouse[t].push({ userId: id });
    return id;
  }
  warehouseRowsFor(userId: number): number {
    return WAREHOUSE.reduce((n, t) => n + this.warehouse[t].filter((r) => r.userId === userId).length, 0);
  }

  notFound(): never {
    throw new Prisma.PrismaClientKnownRequestError("Record to delete does not exist.", { code: "P2025", clientVersion: "fake" });
  }

  client() {
    // The fake client's methods are closures handed out on their own; one name for the store they share.
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const s = this;
    const deleteMany = (t: WarehouseTable) => async ({ where }: { where: { userId: number } }) => {
      const before = s.warehouse[t].length;
      s.warehouse[t] = s.warehouse[t].filter((r) => r.userId !== where.userId);
      const count = before - s.warehouse[t].length;
      s.writes.push({ op: "deleteMany", table: t, key: where.userId });
      return { count };
    };
    const tx = {
      userSync: {
        findUnique: async ({ where }: { where: { email: string } }) => {
          const r = s.userSync.get(where.email);
          const read = r ? { ...r } : null;
          // TODO 154: a test can hold one request between its read and its write (holdNextRead), so two pushes race
          // deterministically: the held one carries what it read while another request writes.
          const hold = s.holds.get(where.email);
          if (hold) { s.holds.delete(where.email); hold.arrived(); await hold.gate; }
          return read;
        },
        // TODO 154: the push's conditional write -- it applies only while the row is still the one the push read
        // (the same syncedAt), and says how many rows it changed.
        updateMany: async ({ where, data }: { where: { email: string; syncedAt?: Date }; data: Partial<UserSyncRow> }) => {
          const existing = s.userSync.get(where.email);
          if (!existing || (where.syncedAt !== undefined && existing.syncedAt.getTime() !== where.syncedAt.getTime())) return { count: 0 };
          s.userSync.set(where.email, { ...existing, ...data });
          s.writes.push({ op: "updateMany", table: "userSync", key: where.email });
          return { count: 1 };
        },
        // TODO 154: a new copy; a second copy for one email fails as Postgres's unique index does (P2002).
        create: async ({ data }: { data: Partial<UserSyncRow> & { email: string } }) => {
          refuseProtected(data.email);
          if (s.userSync.has(data.email)) {
            throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields: (`email`)", { code: "P2002", clientVersion: "fake" });
          }
          const row: UserSyncRow = { id: s.nextId++, dataJson: "{}", authTokenHash: null, recoveryTokenHash: null, syncedAt: new Date(), ...data };
          s.userSync.set(data.email, row);
          s.writes.push({ op: "create", table: "userSync", key: data.email });
          return { ...row };
        },
        upsert: async ({ where, create, update }: { where: { email: string }; create: Partial<UserSyncRow>; update: Partial<UserSyncRow> }) => {
          refuseProtected(where.email);
          const existing = s.userSync.get(where.email);
          const next: UserSyncRow = existing
            ? { ...existing, ...update }
            : { id: s.nextId++, email: where.email, dataJson: "{}", authTokenHash: null, recoveryTokenHash: null, syncedAt: new Date(), ...create };
          s.userSync.set(where.email, next);
          s.writes.push({ op: existing ? "upsert:update" : "upsert:create", table: "userSync", key: where.email });
          return { ...next };
        },
        update: async ({ where, data }: { where: { email: string }; data: Partial<UserSyncRow> }) => {
          const existing = s.userSync.get(where.email);
          if (!existing) return s.notFound();
          const next = { ...existing, ...data };
          s.userSync.set(where.email, next);
          s.writes.push({ op: "update", table: "userSync", key: where.email });
          return { ...next };
        },
        delete: async ({ where }: { where: { email: string } }) => {
          const existing = s.userSync.get(where.email);
          if (!existing) return s.notFound();
          s.userSync.delete(where.email);
          s.writes.push({ op: "delete", table: "userSync", key: where.email });
          return existing;
        },
      },
      user: {
        findUnique: async ({ where }: { where: { email: string } }) => s.users.get(where.email) ?? null,
        delete: async ({ where }: { where: { id: number } }) => {
          const found = [...s.users.values()].find((u) => u.id === where.id);
          if (!found) return s.notFound();
          s.users.delete(found.email);
          s.writes.push({ op: "delete", table: "user", key: where.id });
          return found;
        },
      },
      signInGuard: {
        findMany: async ({ where }: { where: { key: { in: string[] } } }) => {
          if (s.signInGuardFails) throw s.signInGuardFails;
          return where.key.in.flatMap((k) => { const r = s.signInGuard.get(k); return r ? [{ ...r }] : []; });
        },
        upsert: async ({ where, create, update }: { where: { key: string }; create: SignInGuardRow; update: Partial<SignInGuardRow> }) => {
          if (s.signInGuardFails) throw s.signInGuardFails;
          const had = s.signInGuard.get(where.key);
          s.signInGuard.set(where.key, had ? { ...had, ...update } : { ...create });
        },
        deleteMany: async ({ where }: { where: { key?: string | { startsWith: string }; OR?: { knownAt?: null; updatedAt: { lt: Date } }[] } }) => {
          if (s.signInGuardFails) throw s.signInGuardFails;
          for (const [k, r] of [...s.signInGuard]) {
            const byKey = typeof where.key === "string" ? k === where.key : !where.key || k.startsWith(where.key.startsWith);
            const byAge = !where.OR || where.OR.some((o) => r.updatedAt < o.updatedAt.lt && (o.knownAt !== null || r.knownAt === null));
            if (byKey && byAge) s.signInGuard.delete(k);
          }
        },
      },
      changedWord: {
        findMany: async () => {
          s.changedWordsReads++;
          if (s.changedWordsFails) throw s.changedWordsFails;
          return [...s.changedWords.values()].map((r) => ({ ...r }));
        },
        upsert: async ({ where, create, update }: { where: { language_english: { language: string; english: string } }; create: { language: string; english: string; line: string }; update: { line: string } }) => {
          if (s.changedWordsFails) throw s.changedWordsFails;
          const key = `${where.language_english.language} ${where.language_english.english}`;
          const had = s.changedWords.get(key);
          s.changedWords.set(key, had ? { ...had, line: update.line } : { language: create.language, english: create.english, line: create.line });
          s.writes.push({ op: "upsert", table: "changedWord", key });
        },
        deleteMany: async ({ where }: { where: { language: string; english: string } }) => {
          if (s.changedWordsFails) throw s.changedWordsFails;
          const key = `${where.language} ${where.english}`;
          const count = s.changedWords.delete(key) ? 1 : 0;
          s.writes.push({ op: "deleteMany", table: "changedWord", key });
          return { count };
        },
      },
      emailCheck: {
        findUnique: async ({ where }: { where: { key: string } }) => {
          if (s.emailCheckFails) throw s.emailCheckFails;
          const r = s.emailCheck.get(where.key);
          return r ? { ...r } : null;
        },
        create: async ({ data }: { data: Partial<EmailCheckRow> & { key: string } }) => {
          if (s.emailCheckFails) throw s.emailCheckFails;
          if (s.emailCheck.has(data.key)) throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields: (`key`)", { code: "P2002", clientVersion: "fake" });
          s.emailCheck.set(data.key, { sent: 0, sentSince: null, lastSentAt: null, codeId: null, codeExpiresAt: null, tries: 0, confirmedAt: null, updatedAt: new Date(), ...data });
        },
        updateMany: async ({ where, data }: { where: EmailCheckWhere; data: EmailCheckData }) => {
          if (s.emailCheckFails) throw s.emailCheckFails;
          let count = 0;
          for (const [k, r] of [...s.emailCheck]) {
            if (!emailCheckMatches(r, where)) continue;
            const { sent, tries, ...rest } = data;
            s.emailCheck.set(k, {
              ...r, ...rest,
              sent: typeof sent === "object" ? r.sent - sent.decrement : sent ?? r.sent,
              tries: typeof tries === "object" ? r.tries + tries.increment : tries ?? r.tries,
            });
            count++;
          }
          return { count };
        },
        deleteMany: async ({ where }: { where: EmailCheckWhere }) => {
          if (s.emailCheckFails) throw s.emailCheckFails;
          for (const [k, r] of [...s.emailCheck]) if (emailCheckMatches(r, where)) s.emailCheck.delete(k);
        },
      },
      factTransaction: { deleteMany: deleteMany("factTransaction") },
      factMonthlySnapshot: { deleteMany: deleteMany("factMonthlySnapshot") },
      goal: { deleteMany: deleteMany("goal") },
      debt: { deleteMany: deleteMany("debt") },
      budget: { deleteMany: deleteMany("budget") },
      dimAccount: { deleteMany: deleteMany("dimAccount") },
    };
    return {
      ...tx,
      $transaction: async <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
      $disconnect: async () => {},
    };
  }
}

export const store = new Store();
/** What src/lib/prisma exports under test. A Proxy so an unimplemented call throws loudly. */
export const prisma = new Proxy(store.client(), {
  get(target, prop) {
    if (prop in target) return (target as Record<string | symbol, unknown>)[prop];
    if (typeof prop === "symbol" || prop === "then") return undefined;
    throw new Error(`fakePrisma: "${String(prop)}" is not implemented -- a route is using a query the fake does not model`);
  },
});
