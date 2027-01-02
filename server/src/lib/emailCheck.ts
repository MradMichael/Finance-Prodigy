/**
 * Confirms that a person can read the email address they gave (docs/plans/email-code.md): a six-digit code is sent there,
 * and the right code is answered with a ticket the app keeps.
 *
 * What the database holds is `email_check`: one row per address that asked, one per client that asked, one for the day.
 * Keys are hashes made under LOG_EMAIL_KEY, so the table names nobody. No code is in it either: a code is worked out again
 * from the row's random id under the same key. Rows go two days after their last use, unless `confirmed_at` is set.
 *
 * The ticket is signed, not stored, so nothing is kept about someone who confirms an address and never turns backup on.
 *
 * Off until the sender's settings, the key and the table are all there; `on()` says so. Off, nothing is asked of anyone.
 */
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { logKeyStatus, emailRef } from "./emailRef";
import { logger } from "./logger";
import type { CodeSender, EmailLanguage } from "./emailSender";

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
export const CODE_LASTS_MS = 15 * MINUTE;
export const TRIES = 5;
/** Between two codes to one address, and how many it gets in 24 hours: nobody's inbox is flooded. */
export const GAP_MS = MINUTE;
export const PER_ADDRESS = 5;
/** From one client address in 24 hours. Generous: a mobile network puts many people behind one. */
export const PER_CLIENT = 20;
/** In all, in 24 hours: under the 100 a Gmail account's scripts may send (Google's own figure). */
export const PER_DAY = 90;
const TICKET_LASTS_MS = 365 * DAY;
const TABLE_ASKED_EVERY_MS = MINUTE;
const TIDY_AFTER_MS = 2 * DAY;

const sign = (what: string) => createHmac("sha256", process.env.LOG_EMAIL_KEY as string).update("essa-email-check:" + what);
const keyOf = (kind: "address" | "client" | "all", value: string) => sign(`${kind}\n${value}`).digest("hex");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The six digits for this address and id. */
const codeFor = (email: string, codeId: string) =>
  String(sign(`code\n${email}\n${codeId}`).digest().readUIntBE(0, 6) % 1_000_000).padStart(6, "0");

const ticketSignature = (email: string, issued: string) => sign(`ticket\n${email}\n${issued}`).digest("base64url");
function makeTicket(email: string, now: number): string {
  const issued = String(Math.floor(now / 1000));
  return `v1.${issued}.${ticketSignature(email, issued)}`;
}
/** Whether this ticket says this address was confirmed, in the last year. */
export function ticketHolds(ticket: string | undefined, email: string, now = Date.now()): boolean {
  if (!ticket || logKeyStatus() !== "ok") return false;
  const [version, issued, signature, more] = ticket.split(".");
  if (version !== "v1" || more !== undefined || !/^\d{1,12}$/.test(issued ?? "") || !signature) return false;
  const age = now - Number(issued) * 1000;
  return same(signature, ticketSignature(email, issued)) && age > -MINUTE && age <= TICKET_LASTS_MS;
}

export type AskResult = { kind: "sent" } | { kind: "off" } | { kind: "wait"; ms: number } | { kind: "full" } | { kind: "failed" };
export type ConfirmResult = { kind: "right"; ticket: string } | { kind: "wrong"; triesLeft: number } | { kind: "expired" } | { kind: "off" };

export interface EmailCheck {
  /** Whether codes can be sent here at all. */
  on(now?: number): Promise<boolean>;
  /** Sends a code to this address. Asked again while one still works, the same code goes again. */
  ask(email: string, client: string, now?: number, language?: EmailLanguage): Promise<AskResult>;
  confirm(email: string, code: string, now?: number): Promise<ConfirmResult>;
  /** An account with a backup sent a ticket that holds: kept, so its other devices don't ask. Never fails the upload. */
  remember(email: string, now?: number): Promise<void>;
  /** Whether that was kept. Null when it can't be said. */
  remembered(email: string, now?: number): Promise<boolean | null>;
  /** The backup was deleted: that goes too. */
  forget(email: string): Promise<void>;
}

type Slot = { ok: true; giveBack: () => Promise<void> } | { ok: false; ms: number };

/** Counts one send against a row's 24 hours, unless it's full or the last was too close. Safe against another at once. */
async function take(key: string, max: number, gapMs: number, now: number): Promise<Slot> {
  for (let attempt = 1; ; attempt++) {
    const row = await prisma.emailCheck.findUnique({ where: { key } });
    if (!row) {
      try {
        await prisma.emailCheck.create({ data: { key, sent: 1, sentSince: new Date(now), lastSentAt: new Date(now), updatedAt: new Date(now) } });
        return { ok: true, giveBack: () => release(key, null) };
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && attempt < 4) continue;
        throw err;
      }
    }
    const since = row.sentSince?.getTime() ?? 0;
    const counting = now - since < DAY;
    if (counting && row.sent >= max) return { ok: false, ms: since + DAY - now };
    const last = row.lastSentAt?.getTime() ?? 0;
    if (gapMs > 0 && now - last < gapMs) return { ok: false, ms: last + gapMs - now };
    const { count } = await prisma.emailCheck.updateMany({
      where: { key, updatedAt: row.updatedAt },
      data: { sent: counting ? row.sent + 1 : 1, sentSince: counting ? row.sentSince : new Date(now), lastSentAt: new Date(now), updatedAt: new Date(Math.max(now, row.updatedAt.getTime() + 1)) },
    });
    if (count === 1) return { ok: true, giveBack: () => release(key, row.lastSentAt) };
    // Another request counted first: read again. Still losing after a few, it waits like any other.
    if (attempt >= 4) return { ok: false, ms: gapMs || MINUTE };
  }
}

/** A send that didn't happen doesn't count. */
async function release(key: string, lastSentAt: Date | null): Promise<void> {
  await prisma.emailCheck.updateMany({ where: { key, sent: { gt: 0 } }, data: { sent: { decrement: 1 }, lastSentAt } });
}

export function createEmailCheck(sender: CodeSender): EmailCheck {
  let table = { there: false, askedAt: -Infinity };
  let tidiedAt = 0;
  const kept = new Set<string>(); // so an account's every upload doesn't write it again; a restart starts it empty
  const quietly = async <T>(work: () => Promise<T>): Promise<T | null> => {
    try { return await work(); }
    catch (err) {
      logger.warn("email_check_unavailable", { code: (err as { code?: unknown } | null)?.code ?? null });
      return null;
    }
  };

  async function on(now = Date.now()): Promise<boolean> {
    if (logKeyStatus() !== "ok" || !sender.ready()) return false;
    if (now - table.askedAt >= TABLE_ASKED_EVERY_MS || now < table.askedAt) {
      try {
        await prisma.emailCheck.findUnique({ where: { key: "is-the-table-there" } });
        table = { there: true, askedAt: now };
      } catch (err) {
        table = { there: false, askedAt: now };
        logger.warn("email_check_unavailable", { code: (err as { code?: unknown } | null)?.code ?? null });
      }
    }
    return table.there;
  }

  return {
    on,
    async ask(email, client, now = Date.now(), language) {
      if (!(await on(now))) return { kind: "off" };
      if (now - tidiedAt > DAY) {
        tidiedAt = now;
        await prisma.emailCheck.deleteMany({ where: { confirmedAt: null, updatedAt: { lt: new Date(now - TIDY_AFTER_MS) } } });
      }
      const key = keyOf("address", email);
      const taken: Extract<Slot, { ok: true }>[] = [];
      const undo = async () => { for (const t of taken) await t.giveBack(); };
      for (const [k, max, gap] of [[key, PER_ADDRESS, GAP_MS], [keyOf("client", client), PER_CLIENT, 0], [keyOf("all", ""), PER_DAY, 0]] as const) {
        const slot = await take(k, max, gap, now);
        if (slot.ok) { taken.push(slot); continue; }
        await undo();
        const everyone = taken.length === 2;
        logger.warn("email_code_not_sent", { emailRef: emailRef(email), limit: ["address", "client", "day"][taken.length] });
        return everyone ? { kind: "full" } : { kind: "wait", ms: slot.ms };
      }

      const row = await prisma.emailCheck.findUnique({ where: { key } });
      const stillGood = row?.codeId && row.codeExpiresAt && row.codeExpiresAt.getTime() > now && row.tries < TRIES;
      const codeId = stillGood ? (row.codeId as string) : randomBytes(16).toString("hex");
      await prisma.emailCheck.updateMany({
        where: { key },
        data: { codeId, codeExpiresAt: new Date(now + CODE_LASTS_MS), ...(stillGood ? {} : { tries: 0 }) },
      });

      const sent = await sender.send(email, codeFor(email, codeId), language);
      logger.info("email_code_asked", { emailRef: emailRef(email), result: sent });
      if (sent === "sent" || sent === "unsure") return { kind: "sent" };
      await undo();
      return { kind: sent };
    },
    async confirm(email, code, now = Date.now()) {
      if (!(await on(now))) return { kind: "off" };
      const key = keyOf("address", email);
      // The try is counted before it's compared, so tries sent together can't share one.
      const { count } = await prisma.emailCheck.updateMany({
        where: { key, codeId: { not: null }, codeExpiresAt: { gt: new Date(now) }, tries: { lt: TRIES } },
        data: { tries: { increment: 1 } },
      });
      const row = count === 1 ? await prisma.emailCheck.findUnique({ where: { key } }) : null;
      if (!row?.codeId) return { kind: "expired" };
      if (!same(code, codeFor(email, row.codeId))) {
        logger.warn("email_code_wrong", { emailRef: emailRef(email), tries: row.tries });
        return { kind: "wrong", triesLeft: Math.max(0, TRIES - row.tries) };
      }
      logger.info("email_confirmed", { emailRef: emailRef(email) });
      return { kind: "right", ticket: makeTicket(email, now) };
    },
    async remember(email, now = Date.now()) {
      if (!(await on(now))) return;
      const key = keyOf("address", email);
      if (kept.has(key)) return;
      await quietly(async () => {
        const { count } = await prisma.emailCheck.updateMany({ where: { key }, data: { confirmedAt: new Date(now) } });
        if (count === 0) await prisma.emailCheck.create({ data: { key, confirmedAt: new Date(now), updatedAt: new Date(now) } });
        if (kept.size >= 10_000) kept.clear();
        kept.add(key);
      });
    },
    async remembered(email, now = Date.now()) {
      if (!(await on(now))) return null;
      return quietly(async () => !!(await prisma.emailCheck.findUnique({ where: { key: keyOf("address", email) } }))?.confirmedAt);
    },
    async forget(email) {
      if (!(await on())) return;
      const key = keyOf("address", email);
      kept.delete(key);
      await quietly(() => prisma.emailCheck.updateMany({ where: { key }, data: { confirmedAt: null } }));
    },
  };
}
