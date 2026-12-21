// Money you lent (owner, 21 Dec 2026: "Build everything till the end"; plan docs/plans/money-lent.md).
// Who owes you, how much, since when, and what they've paid back. A record of its own: lending and being paid back
// log no entry, so nothing here touches cash, cards, income or spending. Merged between devices like trips
// (lib/syncMerge.ts): by id, a two-sided change to the later edit.
import type { Currency, LocalFinancials } from "./localData";
import { uid, withRate, edited, recordDeletion, roundMoney } from "./localData";
import { isMissing } from "./amount";

export interface LentRepayment {
  id: string;
  /** In the loan's own currency. */
  amount: number;
  /** YYYY-MM-DD, the day it was paid back. */
  date: string;
}

export interface StoredLent {
  id: string;
  /** Who you lent it to. */
  person: string;
  /** In `currency`. TODO 152's rule: null when stored as not-a-number (a missing amount). */
  amount: number | null;
  currency: Currency;
  lbpRateAtEntry?: number;
  /** YYYY-MM-DD, the day you lent it. */
  date: string;
  note?: string;
  repayments: LentRepayment[];
  /** ISO: closed by hand with some still owed (the rest forgiven); cleared by Reopen. */
  closedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export type LentStatus = "open" | "paid_back" | "closed";

export function lentRepaid(l: StoredLent): number {
  return roundMoney((l.repayments ?? []).reduce((s, r) => s + r.amount, 0));
}

/** What's still owed, in the loan's currency, never below 0; null when its amount is missing. */
export function lentOwed(l: StoredLent): number | null {
  if (isMissing(l.amount)) return null;
  return Math.max(0, roundMoney(l.amount! - lentRepaid(l)));
}

export function lentStatus(l: StoredLent): LentStatus {
  const owed = lentOwed(l);
  if (owed !== null && owed <= 0) return "paid_back";
  return l.closedAt ? "closed" : "open";
}

export function buildLent(
  input: { person: string; amount: number; currency: Currency; date: string; note?: string },
  lbpRate: number,
  now: Date = new Date(),
): StoredLent {
  const note = input.note?.trim();
  return edited({
    id: uid(), person: input.person.trim(), amount: input.amount, currency: input.currency,
    ...withRate(input.currency, lbpRate),
    date: input.date, ...(note ? { note } : {}), repayments: [], createdAt: now.toISOString(),
  }, now.toISOString());
}

export function addLent(data: LocalFinancials, l: StoredLent): LocalFinancials {
  return { ...data, moneyLent: [...(data.moneyLent ?? []), l] };
}

function change(data: LocalFinancials, id: string, fn: (l: StoredLent) => StoredLent): LocalFinancials {
  return { ...data, moneyLent: (data.moneyLent ?? []).map((l) => (l.id === id ? fn(l) : l)) };
}

export type RepaymentResult = { ok: true; data: LocalFinancials } | { ok: false; reason: "not_found" | "not_positive" | "more_than_owed" };

/** Records a repayment; refused when it's not above 0 or more than what's still owed. */
export function addRepayment(data: LocalFinancials, id: string, r: { amount: number; date: string }, now: Date = new Date()): RepaymentResult {
  const l = (data.moneyLent ?? []).find((x) => x.id === id);
  if (!l) return { ok: false, reason: "not_found" };
  if (!(r.amount > 0)) return { ok: false, reason: "not_positive" };
  const owed = lentOwed(l);
  if (owed !== null && roundMoney(r.amount) > owed) return { ok: false, reason: "more_than_owed" };
  const at = now.toISOString();
  return { ok: true, data: change(data, id, (x) => edited({ ...x, repayments: [...(x.repayments ?? []), { id: uid(), amount: roundMoney(r.amount), date: r.date }] }, at)) };
}

export function closeLent(data: LocalFinancials, id: string, now: Date = new Date()): LocalFinancials {
  const at = now.toISOString();
  return change(data, id, (x) => edited({ ...x, closedAt: at }, at));
}

export function reopenLent(data: LocalFinancials, id: string, now: Date = new Date()): LocalFinancials {
  const at = now.toISOString();
  return change(data, id, (x) => {
    const { closedAt: _closed, ...rest } = x;
    return edited(rest, at);
  });
}

export function deleteLent(data: LocalFinancials, id: string, now: Date = new Date()): LocalFinancials {
  return { ...data, moneyLent: (data.moneyLent ?? []).filter((l) => l.id !== id), deletedKeys: recordDeletion(data, "moneyLent", id, now) };
}

/** What open loans still owe you, in dollars at today's rates, and how many people; a loan with no figure is named. */
export function lentTotals(
  data: Pick<LocalFinancials, "moneyLent">,
  toUSD: (amount: number, currency?: string) => number,
): { owedUSD: number; people: number; notCounted: string[] } {
  let owed = 0;
  const people = new Set<string>();
  const notCounted: string[] = [];
  for (const l of data.moneyLent ?? []) {
    if (lentStatus(l) !== "open") continue;
    const native = lentOwed(l);
    const usd = native === null ? NaN : toUSD(native, l.currency);
    if (native === null || !Number.isFinite(usd) || (native > 0 && !(usd > 0))) { notCounted.push(l.person); continue; }
    owed += usd;
    people.add(l.person.toLocaleLowerCase());
  }
  return { owedUSD: roundMoney(owed), people: people.size, notCounted };
}
