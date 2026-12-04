// TODO 152, PR B (owner, 2026-12-02: M2 to M7). A stored figure that isn't a number is missing, never 0. A row whose figure is
// missing is left out of totals, plans and net worth, says so on its own line, and is named in a line under each total it's
// left out of. These are the words and the rules every screen and the dashboard read, so none of them can disagree.
import { isMissing } from "./amount";
import type { LocalFinancials, StoredDebt, StoredGoal } from "./localData";

/** M2: a row with an Edit that can give it a figure (debts, goals, recurring payments, entries, trips, foreign cash). */
export const MISSING_EDIT = "Amount missing: edit or remove";
/** M2: a row whose figure can't be edited (an asset's value, a wish's price). */
export const MISSING_READD = "Amount missing: remove it and add it again";
/** M2: a tracked balance, whose figure is given by a check-in. */
export const MISSING_UPDATE = "Amount missing: update or remove";

/** Names as a sentence lists them: "A", "A and B", "A, B and C". */
export function joinNames(names: readonly string[]): string {
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** M4: the line under a total, naming what it leaves out ("A", "A and B", "A, B and C"). */
export function notCountedLine(names: readonly string[]): string {
  return `Not counted, amount missing: ${joinNames(names)}.`;
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * TODO 152, PR B3b (N4, addition 3): a month whose stored net worth left entries out: "Dec 2026 is incomplete. Not counted,
 * amount missing: Gum (01/12/2026)." With `cap` (the chart's line, L1), up to that many names, then "and N more"; without
 * it (the printed report, the tooltip), every name.
 */
export function incompleteMonthLine(ym: string, names: readonly string[], cap?: number): string {
  const [y, m] = ym.split("-").map(Number);
  const listed = cap !== undefined && names.length > cap ? `${names.slice(0, cap).join(", ")} and ${names.length - cap} more` : joinNames(names);
  return `${MONTHS_SHORT[m - 1]} ${y} is incomplete. Not counted, amount missing: ${listed}.`;
}

/** A debt whose balance is missing: out of every total, the plan and net worth, never paid off. */
export const debtBalanceMissing = (d: Pick<StoredDebt, "openingBalance">): boolean => isMissing(d.openingBalance);

/** M7: a debt with its APR or minimum missing keeps its balance in the totals and net worth, and is out of the payoff plan. */
export const debtTermsMissing = (d: Pick<StoredDebt, "apr" | "minPayment">): boolean => isMissing(d.apr) || isMissing(d.minPayment);

/** M3: a goal whose target is missing: what's saved still counts; it has no percent or pace and is never achieved. */
export const goalTargetMissing = (g: Pick<StoredGoal, "targetAmount">): boolean => isMissing(g.targetAmount);

/**
 * A goal whose saved figure is missing: one from before openings (plan H 5a) whose stored total isn't a number, or one whose
 * opening isn't. Its saved figure is out of net worth and holdings, and it's never achieved.
 */
export const goalSavedMissing = (g: Pick<StoredGoal, "openingAmount" | "currentAmount">): boolean =>
  g.openingAmount == null ? isMissing(g.currentAmount) : !Number.isFinite(g.openingAmount);

/** M4: what "Cash & assets, by currency" leaves out: assets with no value, goals with no saved figure, tracked balances with none. */
export function holdingsNotCounted(d: Pick<LocalFinancials, "assets" | "goals" | "trackedBalances">): string[] {
  return [
    ...(d.assets ?? []).filter((a) => isMissing(a.value)),
    ...(d.goals ?? []).filter(goalSavedMissing),
    ...(d.trackedBalances ?? []).filter((b) => isMissing(b.startingBalance)),
  ].map((r) => r.name);
}

/** A goal with either figure missing: out of the score, the pace and the plan. */
export const goalMissing = (g: Pick<StoredGoal, "targetAmount" | "openingAmount" | "currentAmount">): boolean => goalTargetMissing(g) || goalSavedMissing(g);
