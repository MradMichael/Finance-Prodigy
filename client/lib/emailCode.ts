"use client";

/**
 * The emailed code that confirms an address (docs/plans/email-code.md): asking for one, checking it, and the ticket the
 * right code brings, which this device keeps for its uploads. The words are in lib/emailCodeMessages.ts.
 */
import { apiUrl } from "./appTarget";
import { getSession } from "./auth";
import { currentLanguage } from "./words";

/** The server can take most of a minute to wake, then the email service answers. */
const ANSWER_WITHIN_MS = 55_000;

type Answer = { status: number; json: { [key: string]: unknown } | null };
async function call(path: string, body?: Record<string, unknown>): Promise<Answer | null> {
  try {
    const res = await fetch(apiUrl(path), {
      ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { method: "GET" }),
      signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
    });
    const json: unknown = await res.json().catch(() => null);
    return { status: res.status, json: json !== null && typeof json === "object" ? (json as Answer["json"]) : null };
  } catch {
    return null;
  }
}

/** Whether the server asks for codes at all. Null when it can't say. */
export async function emailCodesOn(): Promise<boolean | null> {
  const r = await call("/api/auth/email-code");
  return typeof r?.json?.on === "boolean" ? r.json.on : null;
}

/** "unavailable": the email service is down, or the day's emails are used up. "unreachable": no answer, so one may have gone. */
export type CodeAsked = { kind: "sent" } | { kind: "off" } | { kind: "wait"; seconds: number } | { kind: "unavailable" } | { kind: "unreachable" };

export async function sendEmailCode(email: string): Promise<CodeAsked> {
  const language = currentLanguage();
  const r = await call("/api/auth/email-code", { email, ...(language === "en" ? {} : { language }) });
  if (r?.json?.ok === true) return { kind: "sent" };
  // A server from before this has no such address.
  if (r?.json?.code === "off" || r?.status === 404) return { kind: "off" };
  if (r?.status === 429) return { kind: "wait", seconds: typeof r.json?.retryAfterSeconds === "number" ? r.json.retryAfterSeconds : 15 * 60 };
  if (r?.json?.code === "failed" || r?.json?.code === "full") return { kind: "unavailable" };
  return { kind: "unreachable" };
}

export type CodeChecked = { kind: "right"; ticket: string } | { kind: "wrong"; triesLeft: number } | { kind: "expired" } | { kind: "off" } | { kind: "wait"; seconds: number } | { kind: "unreachable" };

export async function checkEmailCode(email: string, code: string): Promise<CodeChecked> {
  const r = await call("/api/auth/email-confirm", { email, code });
  if (r?.json?.ok === true && typeof r.json.ticket === "string") return { kind: "right", ticket: r.json.ticket };
  if (r?.json?.code === "wrong_code") return { kind: "wrong", triesLeft: typeof r.json.triesLeft === "number" ? r.json.triesLeft : 0 };
  if (r?.json?.code === "expired") return { kind: "expired" };
  if (r?.json?.code === "off") return { kind: "off" };
  if (r?.status === 429) return { kind: "wait", seconds: 15 * 60 };
  return { kind: "unreachable" };
}

// The ticket isn't sealed under the data key: it opens nothing and changes no backup that exists. All it does is let a
// first backup start under this address.
const PREFIX = "essa_email_ok_";
const plain = (email: string) => email.trim().toLowerCase();

type Kept = { email: string; ticket?: string };
function keptFor(email: string): Kept | null {
  try {
    const kept = JSON.parse(localStorage.getItem(PREFIX + (getSession()?.userId ?? "")) ?? "null") as Partial<Kept> | null;
    return kept?.email === plain(email) ? { email: kept.email, ...(typeof kept.ticket === "string" ? { ticket: kept.ticket } : {}) } : null;
  } catch {
    return null;
  }
}

export function keepEmailTicket(userId: string, email: string, ticket: string): void {
  try { localStorage.setItem(PREFIX + userId, JSON.stringify({ email: plain(email), ticket })); } catch { /* storage refused: it's asked for again before a backup starts */ }
}

/** The signed-in account's ticket for its address. */
export function emailTicketFor(email: string): string | undefined {
  return keptFor(email)?.ticket;
}

/** The server says this account's address was confirmed on another device. */
export function noteEmailConfirmed(userId: string, email: string): void {
  if (keptFor(email)) return;
  try { localStorage.setItem(PREFIX + userId, JSON.stringify({ email: plain(email) })); } catch { /* storage refused: Profile offers it, which does no harm */ }
}

/** Whether this device knows the signed-in account's address is confirmed. */
export const emailConfirmedHere = (email: string): boolean => keptFor(email) !== null;
