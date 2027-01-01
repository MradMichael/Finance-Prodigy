// What a warning's percentage on Home's Budget card is a percentage of (docs/plans/laptop-test-small-fixes.md, 2, and
// docs/plans/four-from-the-list.md, 2 and 5), and what Log an entry's savings target is made of
// (docs/plans/savings-target-words.md): this period's target plus what past periods carried over (computeDashboard's
// budgetRollover). Words only.
import { dollars, percent } from "./figures";
import { PastPeriods, pastPeriods, thisPeriod } from "./phrases";
import { t } from "./words";

/** What the sentences below are filled with. In whole dollars, so the two parts add up to the total shown. */
function parts(target: number, carried: number, noun: string) {
  const own = Math.round(target);
  const past = Math.round(carried);
  return { past, values: { total: dollars(Math.max(0, own + past)), own: dollars(own), past: dollars(Math.abs(past)), period: thisPeriod(noun), before: pastPeriods(noun) } };
}

/** Null when nothing was carried over. */
export function savingsTargetNote(target: number, carried: number, noun: string): string | null {
  const { past, values } = parts(target, carried, noun);
  if (past === 0) return null;
  return past > 0
    ? t("That target is {total}: {own} for {period}, plus {past} carried over from {before}.", values)
    : t("That target is {total}: {own} for {period}, less {past} saved ahead in {before}.", values);
}

/**
 * Log an entry's savings target and the line under it: `pct` of this period's whole income, one-time income included, and
 * what past periods carried over. In whole dollars, so the two parts add up to the total shown.
 */
export function savingsTargetWords(pct: number, income: number, target: number, carried: number, noun: string): { total: number; words: string } {
  const own = Math.round(target);
  const past = Math.round(carried);
  const values = { ...parts(target, carried, noun).values, percent: percent(pct), income: dollars(Math.round(income)) };
  if (past === 0) return { total: own, words: t("{percent} of {period}'s {income} income.", values) };
  return {
    total: Math.max(0, own + past),
    words: past > 0
      ? t("{percent} of {period}'s {income} income is {own}, plus {past} carried over from {before}.", values)
      : t("{percent} of {period}'s {income} income is {own}, less {past} saved ahead in {before}.", values),
  };
}

/** Needs and Wants: what past periods left unspent adds to this one's budget, and what they overspent comes off it. */
export function spendingBudgetNote(target: number, carried: number, noun: string): string | null {
  const { past, values } = parts(target, carried, noun);
  if (past === 0) return null;
  return past > 0
    ? t("That budget is {total}: {own} for {period}, plus {past} left over from {before}.", values)
    : t("That budget is {total}: {own} for {period}, less {past} overspent in {before}.", values);
}

/**
 * The Budget screen's line under a bar that counts this period alone: what's left, or over, once past periods count too,
 * as Home's warnings count them. Null when nothing was carried over.
 */
export function withPastPeriods(bucket: "NEEDS" | "WANTS" | "SAVINGS", target: number, carried: number, actual: number, noun: string): string | null {
  const own = Math.round(target);
  const past = Math.round(carried);
  if (past === 0) return null;
  const total = Math.max(0, own + past);
  const left = total - Math.round(actual);
  const values = { Before: PastPeriods(noun), past: dollars(Math.abs(past)), total: dollars(total) };
  if (bucket === "SAVINGS") {
    const state = left > 0 ? t("{amount} to go", { amount: dollars(left) }) : t("met");
    return past > 0
      ? t("{Before} fell {past} short, so the target with them is {total}: {state}.", { ...values, state })
      : t("{Before} saved {past} ahead, so the target with them is {total}: {state}.", { ...values, state });
  }
  const state = left > 0 ? t("{amount} left", { amount: dollars(left) }) : left < 0 ? t("{amount} over", { amount: dollars(-left) }) : t("all used");
  return past > 0
    ? t("{Before} left {past}, so the budget with them is {total}: {state}.", { ...values, state })
    : t("{Before} overspent {past}, so the budget with them is {total}: {state}.", { ...values, state });
}
