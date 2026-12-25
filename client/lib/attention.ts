// Which of Home's Needs attention lines show at once (docs/plans/laptop-test-fixes.md, 2). The alerts come most urgent
// first. An old rate always shows, since every figure outside dollars rests on it; the rest can be opened.
import type { DashboardPayload } from "./computeDashboard";

export type Alert = DashboardPayload["alerts"][number];

/** The most urgent lines, always shown. */
const FIRST = 3;
const isOldRate = (a: Alert) => a.id === "rate-stale" || a.id.startsWith("rate-stale-");

export function attentionLines(alerts: readonly Alert[]): { shown: Alert[]; hidden: Alert[] } {
  const shows = (a: Alert, i: number) => i < FIRST || isOldRate(a);
  return { shown: alerts.filter(shows), hidden: alerts.filter((a, i) => !shows(a, i)) };
}
