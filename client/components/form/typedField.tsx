"use client";

import { useState } from "react";
import { useTheme } from "../../contexts/ThemeContext";
import { fmtDate, type Currency } from "../../lib/localData";
import { isMissing } from "../../lib/amount";
import { fmtForeign } from "../../lib/foreignCash";
import { fmtCur } from "../screens/shared";
import { percent } from "../../lib/figures";
import { t } from "../../lib/words";

/**
 * TODO 151 (owner-approved 2026-12-07): one field of an editor, by Edit asset's rule (TODO 145).
 *
 * Untouched (`typed` null), the field shows the record as it is now (`live`, from the page's current data at each render),
 * so a change another device made while the editor is open shows in it, and Save leaves the field as the record has it.
 * Typed, Save writes it when it differs from the record at Save.
 *
 * `base` is the record's value when the field was first typed. If the record has moved from it since, another device changed
 * what was typed over: `clash(writes)` is true while Save would write over it (`writes`: the typed value differs from the
 * record now), and the editor says so under the field (Q1, owner: only then).
 *
 * Owner, 2026-12-09: a field counts as touched from the first key, a half-typed date included. A field that reports a value
 * only once it's whole (the date field) calls `touch` as typing starts: from then it holds what it showed, so a change from
 * another device never replaces what's being typed.
 */
export function useTypedField<V, D>(live: V, toDraft: (v: V) => D) {
  const [state, setState] = useState<{ typed: D; base: V } | null>(null);
  return {
    shown: state === null ? toDraft(live) : state.typed,
    typed: state === null ? null : state.typed,
    /** Typed into, for a field whose own draft can be null (Edit entry's detached parts). */
    touched: state !== null,
    set: (d: D) => setState((s) => ({ typed: d, base: s === null ? live : s.base })),
    touch: () => setState((s) => s ?? { typed: toDraft(live), base: live }),
    reset: () => setState(null),
    clash: (writes: boolean) => state !== null && writes && !sameValue(state.base, live),
  };
}

/** Plain data equal: numbers, strings, null and undefined (alike), arrays and objects by their contents, not key order. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b || (a == null && b == null)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((x, i) => sameValue(x, (b as unknown[])[i]));
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * Q1's line (owner, 2026-12-07), by field type: the new value as the app shows it, or "Cleared" when it's gone. Each ends
 * with what Save does about it (owner's wording, 2026-12-09).
 */
export const elsewhereCleared = () => t("Cleared on another device while you were editing. Saving keeps yours.");
/** For a list or long text (a trip's category budgets, places and notes): said without the value. */
export const elsewhereChanged = () => t("Changed on another device while you were editing. Saving keeps yours.");
const to = (shown: string) => t("Changed on another device to {value} while you were editing. Saving keeps yours.", { value: shown });
const quoted = (text: string) => t("\"{text}\"", { text });
export const elsewhere = {
  money: (n: number | null | undefined, currency: Currency) => (isMissing(n ?? null) ? elsewhereCleared() : to(fmtCur(n ?? null, currency))),
  /** A foreign amount (Edit entry's euros received or changed back), in its own currency. */
  foreign: (n: number | null | undefined, code: string) => (isMissing(n ?? null) ? elsewhereCleared() : to(fmtForeign(n ?? null, code))),
  text: (s: string | null | undefined) => (s?.trim() ? to(quoted(s)) : elsewhereCleared()),
  emoji: (s: string | null | undefined) => (s?.trim() ? to(s) : elsewhereCleared()),
  date: (iso: string | null | undefined) => (iso ? to(fmtDate(iso)) : elsewhereCleared()),
  percent: (n: number | null | undefined) => (isMissing(n ?? null) ? elsewhereCleared() : to(percent(n!))),
  /** A choice by the label its control shows. */
  choice: (label: string) => to(quoted(label)),
  /** A recurring payment's end: never, a date, or a total. */
  ends: (endDate: string | null | undefined, total: number | null | undefined, currency: Currency) =>
    to(endDate ? t("end on {date}", { date: fmtDate(endDate) }) : total ? t("end after {amount} in total", { amount: fmtCur(total, currency) }) : t("never end")),
  changed: elsewhereChanged,
};

/**
 * Owner, 2026-12-09: under a row of narrow boxes, the lines sit full width under the row, each naming its field: "Min/mo:
 * changed on another device to $220.00 while you were editing. Saving keeps yours."
 */
export const named = (field: string, text: string | null) => (text ? t("{field}: {note}", { field, note: text.charAt(0).toLowerCase() + text.slice(1) }) : null);

/** The line's id, from its field's. */
export const elsewhereId = (fieldId: string) => `${fieldId}-elsewhere`;
/** A field's aria-describedby: its own ids, and the line's while it says something. */
export const describedBy = (...ids: (string | null | undefined | false)[]) => ids.filter(Boolean).join(" ") || undefined;

/**
 * The line under a field typed here and also changed on another device. As MoneyInput's limit line: always in place
 * (aria-live), so a screen reader hears it appear, and empty, taking no room, otherwise. Brass: a caution, not an error
 * (coral is the design's colour for attention); 4.5:1 on every surface in all six themes (lib/theme.contrast.test.ts).
 */
export function ElsewhereLine({ id, text }: { id: string; text: string | null }) {
  const T = useTheme();
  return <p id={id} aria-live="polite" className={text ? "text-[11px] mt-1 px-1" : ""} style={text ? { color: T.brass } : undefined}>{text ?? ""}</p>;
}
