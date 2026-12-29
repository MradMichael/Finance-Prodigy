/**
 * lib/accountLimit.ts's records in the database (docs/plans/lock-kept.md), so a restart keeps them.
 *
 * What's kept is a hash of a hash: the limit's own key, hashed again under LOG_EMAIL_KEY, which isn't in the database, so
 * a copy of the table can't be matched to an email or an address by trying them. Without a usable key nothing is kept,
 * and the limit goes on in memory.
 */
import { createHmac } from "crypto";
import { prisma } from "./prisma";
import { logKeyStatus } from "./emailRef";
import { KNOWN_FOR_MS, type GuardEntry, type GuardStore } from "./accountLimit";

const DAY_MS = 24 * 60 * 60 * 1000;
const usable = () => logKeyStatus() === "ok";
/** Each part of the key by itself, so an account's rows still start with its own. */
const ref = (key: string) =>
  key.split(".").map((part) => createHmac("sha256", process.env.LOG_EMAIL_KEY as string).update("essa-sign-in-guard:" + part).digest("hex")).join(".");

const date = (ms: number) => (ms > 0 ? new Date(ms) : null);
const ms = (d: Date | null) => d?.getTime() ?? 0;

export const signInGuardStore: GuardStore = {
  async load(keys) {
    const found = new Map<string, GuardEntry>();
    if (!usable()) return found;
    const asked = new Map(keys.map((k) => [ref(k), k]));
    for (const r of await prisma.signInGuard.findMany({ where: { key: { in: [...asked.keys()] } } })) {
      found.set(asked.get(r.key) as string, { failures: r.failures, lastFailureAt: ms(r.lastFailureAt), lockedUntil: ms(r.lockedUntil), knownAt: ms(r.knownAt) });
    }
    return found;
  },
  async save(key, e) {
    if (!usable()) return;
    const id = ref(key);
    if (e.failures === 0 && e.knownAt === 0) {
      await prisma.signInGuard.deleteMany({ where: { key: id } });
      return;
    }
    const row = { failures: e.failures, lastFailureAt: date(e.lastFailureAt), lockedUntil: date(e.lockedUntil), knownAt: date(e.knownAt), updatedAt: new Date() };
    await prisma.signInGuard.upsert({ where: { key: id }, create: { key: id, ...row }, update: row });
  },
  async remove(account) {
    if (usable()) await prisma.signInGuard.deleteMany({ where: { key: { startsWith: ref(account) } } });
  },
  async tidy(now) {
    await prisma.signInGuard.deleteMany({
      where: { OR: [{ updatedAt: { lt: new Date(now - KNOWN_FOR_MS) } }, { knownAt: null, updatedAt: { lt: new Date(now - DAY_MS) } }] },
    });
  },
};
