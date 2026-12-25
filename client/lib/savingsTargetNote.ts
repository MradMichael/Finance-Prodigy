// What the savings percentage on Home's Budget card is a percentage of (plan docs/plans/laptop-test-small-fixes.md, 2):
// this period's target plus what past periods carried over (computeDashboard's budgetRollover). Words only.
const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;

/** Null when nothing was carried over. In whole dollars, so the two parts add up to the total shown. */
export function savingsTargetNote(target: number, carried: number, noun: string): string | null {
  const own = Math.round(target);
  const past = Math.round(carried);
  if (past === 0) return null;
  const why = past > 0 ? `plus ${dollars(past)} carried over from past ${noun}s` : `less ${dollars(-past)} saved ahead in past ${noun}s`;
  return `That target is ${dollars(Math.max(0, own + past))}: ${dollars(own)} for this ${noun}, ${why}.`;
}
