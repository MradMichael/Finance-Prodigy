// TODO 155 (owner, 2026-12-04 and 2026-12-10): what an achieved goal says about when. Never an invented date.
//   S1 "Achieved on DD/MM/YYYY": an entry takes it over its target (that entry's day), else a stored date. D1 (b):
//      the stored date also when the opening meets the target (a goal from before openings stored the real day).
//   S2 "Achieved from the start": no entry crosses, no date is stored, and the opening alone meets the target.
//   S3 "Achieved": otherwise (a goal from before openings, with no date).
// The date is goalAchievement's (lib/localData.ts), unchanged: its crossing entry, else the stored date.
import { goalAchievement, fmtDate, roundMoney, type LocalFinancials, type StoredGoal } from "./localData";

export type GoalAchievedWhen = { kind: "on"; day: string } | { kind: "fromStart" } | { kind: "undated" };

/** When an achieved goal was achieved, as far as the data says; null for a goal that isn't achieved. */
export function goalAchievedWhen(g: StoredGoal, d: LocalFinancials): GoalAchievedWhen | null {
  return achievedWhenFrom(g, goalAchievement(g, d));
}

/** The same, from a goalAchievement already worked out (the dashboard has it for every goal). */
export function achievedWhenFrom(g: StoredGoal, a: { achieved: boolean; on: string | null }): GoalAchievedWhen | null {
  if (!a.achieved) return null;
  if (a.on) return { kind: "on", day: a.on };
  // No entry crosses and no date is stored. With an opening, the opening alone meets the target (a target of 0 or less
  // counts as met): there's no other way to be achieved without a crossing.
  const target = g.targetAmount ?? 0;
  if (g.openingAmount != null && (target <= 0 || roundMoney(g.openingAmount) >= target)) return { kind: "fromStart" };
  return { kind: "undated" };
}

export const ACHIEVED_FROM_START = "Achieved from the start";
export const ACHIEVED = "Achieved";

/** S1, S2 or S3, word for word (the owner's, 2026-12-04 and 2026-12-10). */
export function achievedSentence(w: GoalAchievedWhen): string {
  return w.kind === "on" ? `Achieved on ${fmtDate(w.day)}` : w.kind === "fromStart" ? ACHIEVED_FROM_START : ACHIEVED;
}
