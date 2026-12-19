// DD-15, part A (docs/plans/refuse-lira-statement.md): statement import reads every amount as dollars, and the parser
// never reads a currency. Until a lira statement can be imported properly (part B, after the owner's Q16), one that
// looks like lira is refused rather than recorded as dollars.
import type { ParsedTransaction } from "./neoBankAudiParser";

/** A middle purchase this large is lira: a lira card purchase is almost never under L£5,000 (about $0.06), and a dollar card statement whose middle purchase is $5,000 isn't realistic. */
export const LIRA_MEDIAN_PURCHASE = 5_000;

/** True when the statement's median purchase is LIRA_MEDIAN_PURCHASE or more. The median, so one big dollar payment (rent) doesn't trip it. */
export function looksLikeLiraStatement(transactions: readonly Pick<ParsedTransaction, "amount">[]): boolean {
  if (transactions.length === 0) return false;
  const sorted = transactions.map((t) => t.amount).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return median >= LIRA_MEDIAN_PURCHASE;
}
