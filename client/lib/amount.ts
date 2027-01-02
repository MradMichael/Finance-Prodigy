import { plainNumber } from "./digits";
import { number } from "./figures";
import { t } from "./words";

// TODO 150 (AUDIT 2.4.201; owner, 2026-12-01): the one way an amount box is read. A lone "." read as not-a-number, and a
// figure of 309 digits as infinity; both were saved, and JSON keeps both as nothing.

/** What an amount box holds, or null when it isn't a number: empty, a lone "." or "-", or too many digits to be one. */
export function parseAmount(text: string): number | null {
  const n = read(text);
  return Number.isFinite(n) ? n : null;
}

/** What an amount box is left with once it's left: nothing if it isn't a number, the ceiling if it's past it. */
export function settleAmount(text: string, max: number, allowNegative = false): string {
  const n = read(text);
  if (Number.isNaN(n)) return "";
  if (n > max) return String(max);
  if (allowNegative && n < -max) return String(-max);
  return text;
}

const read = (text: string) => parseFloat(withDecimalPoint(plainNumber(text)));

/**
 * The text with a point for its decimal mark and no thousands commas (plan docs/plans/decimal-comma.md). A comma is the
 * decimal mark unless it plainly groups thousands: with a point in the text, every comma groups; with none, commas group
 * only when the part before the first is 1 to 3 digits not starting with 0 and every part after one is exactly 3 digits.
 * Otherwise the last comma is the decimal mark and any earlier one is dropped. "12,50" is "12.50"; "1,000" is "1000".
 */
export function withDecimalPoint(text: string): string {
  if (!text.includes(",")) return text;
  if (text.includes(".")) return text.replace(/,/g, "");
  const parts = text.trim().split(",");
  const lead = parts[0].replace(/^-/, "");
  if (/^[1-9]\d{0,2}$/.test(lead) && parts.slice(1).every((p) => /^\d{3}$/.test(p))) return text.replace(/,/g, "");
  const last = text.lastIndexOf(",");
  return text.slice(0, last).replace(/,/g, "") + "." + text.slice(last + 1);
}

/**
 * TODO 152, PR C (owner: M8, M9): whether what a box holds is past its limit (either way, for a box that takes a minus). Such
 * a box is cut when it's left (settleAmount); until then its form's Add or Save is off and Enter saves nothing, so the cut
 * figure is seen before it's saved. Text that isn't a number isn't past anything (TODO 150 empties it).
 */
export function overLimit(text: string, max: number, allowNegative = false): boolean {
  const n = parseAmount(text);
  return n !== null && (n > max || (allowNegative && n < -max));
}

/** A limit or a cut figure as the line reads it: its thousands, no currency sign (one box doesn't know its own). */
const figure = (n: number) => number(n, 2);
/** M8, D-S1: while what's typed is past the limit. */
export const limitLine = (max: number) => t("The most this box takes is {amount}.", { amount: figure(max) });
/** M8, D-S2: once it's cut, until the box changes. */
export const cutLine = (to: number) => t("Cut to {amount}, the most this box takes.", { amount: figure(to) });

/** TODO 152 (owner, 2026-12-01): what a figure stored as not-a-number (null) says, wherever it would be shown. Never $0. */
export const amountMissing = () => t("Amount missing");

/** A missing figure (null) counts as nothing in a sum, as it did before #36 (TODO 152, PR B leaves its row out). Never stored. */
export const orZero = (n: number | null | undefined): number => (n == null || !Number.isFinite(n) ? 0 : n);

/** Whether a stored figure is missing: null, as JSON keeps not-a-number, or not a number in memory. */
export const isMissing = (n: number | null | undefined): n is null => n == null || !Number.isFinite(n);
