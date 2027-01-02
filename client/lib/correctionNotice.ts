// Phase 2.8.5d: what the merge notice says about two devices' corrections to
// one account (lib/concurrentCorrections.ts).
//
// 2.8.5e: APPROVED by the owner. Sentences 1-4 (later, later without figures,
// same, close) as drafted (session 42); the crossed sentences (5, 6) on the
// owner's pattern (session 43): no signed figure, the action named by account
// and direction (movementPhrase).
// lib/concurrent-corrections.merge.test.ts pins every sentence, so changing
// one is deliberate.
import type { CorrectionClash } from "./concurrentCorrections";
import { noticeMoney } from "./noticeMoney";
import { t, tn } from "./words";

/** The account as a sentence names it: the noun the other merge sentences use for a goal or debt. */
function nounOf(c: Pick<CorrectionClash, "account" | "name">): string {
  if (c.account === "ef") return t("your safety net");
  return c.account === "debt" ? t('the debt "{name}"', { name: c.name }) : t('the goal "{name}"', { name: c.name });
}

/**
 * 2.8.5e (owner-approved, session 43): what the other device recorded, named
 * by the account and the way it moved the balance, never as a signed figure.
 * A contribution raises a goal; a payment lowers a debt; a deposit raises the
 * safety net and a withdrawal lowers it. The other way (a debt raised, a goal
 * lowered), or movements in both directions, is "an increase of" / "a
 * decrease of" the net change. Several in one direction: a count and a total.
 * Each direction is re-derived from real rows in concurrent-corrections.test.ts.
 */
function movementPhrase(c: Pick<CorrectionClash, "account" | "currency" | "moved" | "movedCount" | "movedDirection">): string {
  const moved = c.moved ?? 0;
  const total = noticeMoney(Math.abs(moved), c.currency);
  const named = c.movedDirection === "mixed" ? null
    : c.account === "goal" ? (c.movedDirection === "up" ? "contribution" : null)
    : c.account === "debt" ? (c.movedDirection === "down" ? "payment" : null)
    : c.movedDirection === "up" ? "deposit" : "withdrawal";
  if (named == null) return moved > 0 ? t("an increase of {total}", { total }) : t("a decrease of {total}", { total });
  const n = c.movedCount ?? 1;
  switch (named) {
    case "contribution": return tn(n, "a contribution of {total}", "{n} contributions totalling {total}", { total });
    case "payment": return tn(n, "a payment of {total}", "{n} payments totalling {total}", { total });
    case "deposit": return tn(n, "a deposit of {total}", "{n} deposits totalling {total}", { total });
    case "withdrawal": return tn(n, "a withdrawal of {total}", "{n} withdrawals totalling {total}", { total });
  }
}

/** One clash, as the notice says it. Figures in the account's own currency. */
export function correctionSentence(c: Omit<CorrectionClash, "id">): string {
  const what = nounOf(c);
  const money = (n: number) => noticeMoney(n, c.currency);
  switch (c.how) {
    case "later":
      return c.kept != null && c.other != null
        // The owner's wording (2026-12-07): which figure was kept, and which wasn't.
        ? t("Both devices corrected {what}. Kept the later correction, {kept}. The other correction, {other}, wasn't kept; it's in Recently deleted.", { what, kept: money(c.kept), other: money(c.other) })
        : t("Both devices corrected {what}. Kept the later correction. The other one is in Recently deleted.", { what });
    case "same":
      return t("Both devices corrected {what} to {kept} — kept one; the duplicate is in Recently deleted.", { what, kept: money(c.kept!) });
    case "close":
      return t("Both devices corrected {what}, and one of the corrections belongs to a closed cycle, so ESSA kept both: it now shows {result}. If that's wrong, correct it once more.", { what, result: money(c.result!) });
    case "crossed":
      return c.kept != null
        ? t("One device set {what} to {kept} while the other recorded {movement}. ESSA kept both, so it now shows {result}. If {kept} was right, correct it once more.", { what, kept: money(c.kept), movement: movementPhrase(c), result: money(c.result!) })
        : t("One device corrected {what} while the other recorded {movement}. ESSA kept both, so it now shows {result}. If that's wrong, correct it once more.", { what, movement: movementPhrase(c), result: money(c.result!) });
  }
}
