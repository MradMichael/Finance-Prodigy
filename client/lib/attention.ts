import type { DashboardPayload } from "./computeDashboard";

export type Alert = DashboardPayload["alerts"][number];

/** Home's Needs attention shows this many lines before the rest is hidden. */
const LIMIT = 3;

/** STUB */
export function attentionLines(alerts: Alert[]): { shown: Alert[]; hidden: Alert[] } {
  return { shown: alerts.slice(0, LIMIT), hidden: [] };
}
