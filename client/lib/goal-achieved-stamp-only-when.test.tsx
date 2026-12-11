// TODO 155, D2 (owner, 2026-12-10): Edit goal and a contribution store an achieved date only when they're what makes
// the goal achieved: not achieved before, achieved after. They stored today's date on any save, or the first
// contribution, that left a goal achieved with no date. So a goal created already met by its opening, then renamed or
// added to, said "Achieved on" that later day: an invented date. Lowering the target to what's saved still dates it (the
// day it was met), a crossing contribution still dates it, and a date already stored is never changed here.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import EditGoalSheet from "../components/EditGoalSheet";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, applyGoalContribution, type LocalFinancials, type StoredGoal, type StoredTransaction } from "./localData";

const NOW = new Date(2026, 11, 10, 12, 0); // 10 December 2026, local noon
const TODAY = "2026-12-10";
const RATE = 89_500;
const goal = (o: Partial<StoredGoal> = {}): StoredGoal => ({
  id: "g1", name: "Car fund", emoji: "C", targetAmount: 1200, currentAmount: 1300, openingAmount: 1300, currency: "USD", targetDate: "2027-03-01",
  createdAt: "2026-09-01T09:00:00.000Z", updatedAt: "2026-09-01T09:00:00.000Z", ...o,
});
const data = (g: StoredGoal, transactions: StoredTransaction[] = []) => ({ ...DEFAULT_DATA, income: 3000, goals: [g], transactions }) as LocalFinancials;

function save(d: LocalFinancials, field: string, value: string): StoredGoal {
  const onChange = vi.fn<(x: LocalFinancials) => void>();
  render(<ThemeProvider><EditGoalSheet goal={d.goals[0]} financials={d} onChange={onChange} onClose={vi.fn()} /></ThemeProvider>);
  fireEvent.change(document.getElementById(field)!, { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  return onChange.mock.calls.at(-1)![0].goals[0];
}
const contribute = (g: StoredGoal, amount: number, transactions: StoredTransaction[] = []) =>
  applyGoalContribution([g], g.id, amount, RATE, { date: TODAY }, transactions)!.goals[0];

beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Edit goal", () => {
  it("renaming a goal already met by its opening stores no date", () => {
    expect(save(data(goal()), "edit-goal-name", "Car savings").achievedAt).toBeUndefined();
  });
  it("lowering its target further, still met before and after, stores no date", () => {
    expect(save(data(goal()), "edit-goal-target", "1100").achievedAt).toBeUndefined();
  });
  it("lowering the target to what's saved stores today: the save is what met it (pin)", () => {
    expect(save(data(goal({ targetAmount: 1500 })), "edit-goal-target", "1200").achievedAt).toBe(TODAY);
  });
  it("a date already stored is kept on a rename (pin)", () => {
    expect(save(data(goal({ achievedAt: "2026-10-02" })), "edit-goal-name", "Car savings").achievedAt).toBe("2026-10-02");
  });
  it("raising the target above what's saved clears the date, as before (pin)", () => {
    expect(save(data(goal({ achievedAt: "2026-10-02" })), "edit-goal-target", "1500").achievedAt).toBeUndefined();
  });
});

describe("a contribution", () => {
  it("to a goal already achieved stores no date", () => {
    expect(contribute(goal(), 50).achievedAt).toBeUndefined();
  });
  it("that takes it over its target stores today (pin)", () => {
    expect(contribute(goal({ openingAmount: 1100, currentAmount: 1100 }), 200).achievedAt).toBe(TODAY);
  });
  it("from before openings, already over its target, stores no date", () => {
    expect(contribute(goal({ openingAmount: undefined, currentAmount: 1300 }), 50).achievedAt).toBeUndefined();
  });
  it("from before openings, taking it over its target, stores today (pin)", () => {
    expect(contribute(goal({ openingAmount: undefined, currentAmount: 1100 }), 200).achievedAt).toBe(TODAY);
  });
  it("a date already stored is kept (pin)", () => {
    expect(contribute(goal({ achievedAt: "2026-10-02" }), 50).achievedAt).toBe("2026-10-02");
  });
});
