// What a warning's percentage on Home's Budget card is a percentage of (docs/plans/laptop-test-small-fixes.md, 2, and
// docs/plans/four-from-the-list.md, 2 and 5): this period's target plus what past periods carried over (computeDashboard's
// budgetRollover). Words only.
const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;

/** Null when nothing was carried over. In whole dollars, so the two parts add up to the total shown. */
function carriedNote(name: string, target: number, carried: number, noun: string, more: string, less: string): string | null {
  const own = Math.round(target);
  const past = Math.round(carried);
  if (past === 0) return null;
  const why = past > 0 ? `plus ${dollars(past)} ${more}` : `less ${dollars(-past)} ${less}`;
  return `That ${name} is ${dollars(Math.max(0, own + past))}: ${dollars(own)} for this ${noun}, ${why} past ${noun}s.`;
}

export function savingsTargetNote(target: number, carried: number, noun: string): string | null {
  return carriedNote("target", target, carried, noun, "carried over from", "saved ahead in");
}

/** Needs and Wants: what past periods left unspent adds to this one's budget, and what they overspent comes off it. */
export function spendingBudgetNote(target: number, carried: number, noun: string): string | null {
  return carriedNote("budget", target, carried, noun, "left over from", "overspent in");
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
  if (bucket === "SAVINGS") {
    const why = past > 0 ? `Past ${noun}s fell ${dollars(past)} short` : `Past ${noun}s saved ${dollars(-past)} ahead`;
    return `${why}, so the target with them is ${dollars(total)}: ${left > 0 ? `${dollars(left)} to go` : "met"}.`;
  }
  const why = past > 0 ? `Past ${noun}s left ${dollars(past)}` : `Past ${noun}s overspent ${dollars(-past)}`;
  return `${why}, so the budget with them is ${dollars(total)}: ${left > 0 ? `${dollars(left)} left` : left < 0 ? `${dollars(-left)} over` : "all used"}.`;
}
