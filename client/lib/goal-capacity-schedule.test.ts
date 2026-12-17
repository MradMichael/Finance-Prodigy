// The goals allocation with a monthly capacity that steps up when an obligation ends. Each month, each goal takes
// up to its own monthly need from what the goals before it leave; a finished goal takes nothing, so its share
// passes on. While every goal gets its full need, a flat schedule gives allocateGoalCapacity's answer exactly.
import { describe, it, expect } from "vitest";
import { allocateGoalCapacity, allocateGoalCapacityScheduled, type GoalCapacityInput } from "./goalFeasibility";

const asOf = new Date(2028, 0, 1);
const goals: GoalCapacityInput[] = [
  { id: "a", name: "Soonest", targetAmountUSD: 1200, currentAmountUSD: 0, targetDate: "2029-01-01" },
  { id: "b", name: "Middle", targetAmountUSD: 4000, currentAmountUSD: 1000, targetDate: "2030-01-01" },
  { id: "c", name: "Furthest", targetAmountUSD: 9000, currentAmountUSD: 0, targetDate: "2031-01-01" },
];

describe("a stepped capacity for goals", () => {
  it("a flat schedule that covers every goal's need matches the closed form, goal for goal", () => {
    expect(allocateGoalCapacityScheduled(goals, () => 475, asOf)).toEqual(allocateGoalCapacity(goals, 475, asOf));
  });

  it("a step during the stage brings the later goals forward", () => {
    const flat = allocateGoalCapacity(goals, 150, asOf);
    const stepped = allocateGoalCapacityScheduled(goals, (m) => (m >= 6 ? 150 + 750 : 150), asOf);
    const months = (r: typeof flat, id: string) => r.goals.find((g) => g.id === id)!.projectedMonths;
    expect(months(stepped, "c")!).toBeLessThan(months(flat, "c") ?? Infinity);
    expect(months(stepped, "a")).toBe(months(flat, "a")); // already fully funded at its own pace
  });

  it("a goal no step ever funds stays unreachable", () => {
    const r = allocateGoalCapacityScheduled([{ id: "z", name: "Z", targetAmountUSD: 100, currentAmountUSD: 0, targetDate: "2029-01-01" }], () => 0, asOf);
    expect(r.goals[0].projectedMonths).toBeNull();
  });

  it("a finished goal's share goes to the next goal", () => {
    // $100 a month. A needs $200 by its date ($100 a month), B $600 over 12 months ($50 a month).
    // A takes all $100 for two months; from month 3 B takes its $50 and is done 12 months later.
    const r = allocateGoalCapacityScheduled([
      { id: "a", name: "A", targetAmountUSD: 200, currentAmountUSD: 0, targetDate: "2028-03-01" },
      { id: "b", name: "B", targetAmountUSD: 600, currentAmountUSD: 0, targetDate: "2029-01-01" },
    ], () => 100, asOf);
    expect(r.goals.map((g) => g.projectedMonths)).toEqual([2, 14]);
  });

  it("a goal's last, smaller month leaves the rest of its share to the next goal", () => {
    // $80 a month. A needs $300 in 2 months ($150 a month, more than there is), B $120 over 12 months ($10).
    // A takes $80, $80, $80, then the $60 it still needs, so B starts with $10 in month 4.
    const r = allocateGoalCapacityScheduled([
      { id: "a", name: "A", targetAmountUSD: 300, currentAmountUSD: 0, targetDate: "2028-03-01" },
      { id: "b", name: "B", targetAmountUSD: 120, currentAmountUSD: 0, targetDate: "2029-01-01" },
    ], () => 80, asOf);
    expect(r.goals.map((g) => g.projectedMonths)).toEqual([4, 15]);
  });

  it("a goal never takes more than its own monthly need, even once the goals before it are done", () => {
    const r = allocateGoalCapacityScheduled([
      { id: "a", name: "A", targetAmountUSD: 100, currentAmountUSD: 0, targetDate: "2028-02-01" },
      { id: "b", name: "B", targetAmountUSD: 600, currentAmountUSD: 0, targetDate: "2029-01-01" },
    ], () => 1000, asOf);
    expect(r.goals.map((g) => g.projectedMonths)).toEqual([1, 12]);
  });
});
