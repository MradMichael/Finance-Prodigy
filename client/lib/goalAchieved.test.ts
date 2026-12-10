// TODO 155 (owner, 2026-12-04 and 2026-12-10): what an achieved goal says about when, from one rule.
//   S1 "Achieved on DD/MM/YYYY": an entry crosses the target (its day), else a stored date (D1 (b): also when the
//      opening meets the target);
//   S2 "Achieved from the start": no entry crosses, no date is stored, and the opening alone meets the target;
//   S3 "Achieved": otherwise (a goal from before openings, with no date). Never an invented date.
// goalAchievement (lib/localData.ts) is unchanged; this reads it, plus the opening test.
import { describe, it, expect } from "vitest";
import { goalAchievedWhen, achievedSentence } from "./goalAchieved";
import { DEFAULT_DATA, type LocalFinancials, type StoredGoal, type StoredTransaction } from "./localData";

const goal = (o: Partial<StoredGoal>): StoredGoal => ({
  id: "g1", name: "Laptop", emoji: "L", targetAmount: 1200, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate: "2027-03-01",
  createdAt: "2026-05-01T09:00:00.000Z", ...o,
});
let n = 0;
const row = (date: string, amount: number, o: Partial<StoredTransaction> = {}): StoredTransaction => ({
  id: `c${++n}`, amount, currency: "USD", bucket: "SAVINGS", description: "Goal", date, goalId: "g1", createdAt: `${date}T09:00:00.000Z`, ...o,
}) as StoredTransaction;
const data = (goals: StoredGoal[], transactions: StoredTransaction[] = []) =>
  ({ ...DEFAULT_DATA, income: 3000, goals, transactions }) as LocalFinancials;
const when = (g: StoredGoal, rows: StoredTransaction[] = []) => goalAchievedWhen(g, data([g], rows));

describe("dated", () => {
  it("an entry crosses: its day, not the day it was typed in, and not a stored date", () => {
    const g = goal({ targetAmount: 600, openingAmount: 400, achievedAt: "2026-10-02" });
    expect(when(g, [row("2026-09-28", 200, { createdAt: "2026-10-02T09:00:00.000Z" })])).toEqual({ kind: "on", day: "2026-09-28" });
  });
  it("dips under and crosses again: the last crossing", () => {
    const g = goal({ targetAmount: 100, openingAmount: 0 });
    expect(when(g, [row("2026-10-01", 100), row("2026-10-05", -50), row("2026-10-09", 60)])).toEqual({ kind: "on", day: "2026-10-09" });
  });
  it("D1 (b): the opening meets the target and a date is stored: the stored day", () => {
    expect(when(goal({ targetAmount: 1200, openingAmount: 1300, achievedAt: "2026-10-02" }))).toEqual({ kind: "on", day: "2026-10-02" });
  });
  it("no opening (from before openings), a date stored: that day", () => {
    expect(when(goal({ targetAmount: 500, currentAmount: 600, openingAmount: undefined, achievedAt: "2026-08-14" }))).toEqual({ kind: "on", day: "2026-08-14" });
  });
});

describe("from the start", () => {
  it("the opening meets the target, no entry crosses, no date stored", () => {
    expect(when(goal({ targetAmount: 1200, openingAmount: 1300 }))).toEqual({ kind: "fromStart" });
  });
  it("still so with contributions after, none crossing", () => {
    expect(when(goal({ targetAmount: 1200, openingAmount: 1300 }), [row("2026-10-01", 50)])).toEqual({ kind: "fromStart" });
  });
  it("a target of 0 with an opening of 0", () => {
    expect(when(goal({ targetAmount: 0, openingAmount: 0 }))).toEqual({ kind: "fromStart" });
  });
});

describe("undated", () => {
  it("no opening, no date stored", () => {
    expect(when(goal({ targetAmount: 500, currentAmount: 600, openingAmount: undefined }))).toEqual({ kind: "undated" });
  });
});

describe("not achieved: nothing", () => {
  it("short of the target", () => {
    expect(when(goal({ targetAmount: 1200, openingAmount: 1194 }))).toBeNull();
  });
  it("at the target with an entry feeding it left out (its amount missing)", () => {
    expect(when(goal({ targetAmount: 100, openingAmount: 100 }), [row("2026-10-01", null as unknown as number)])).toBeNull();
  });
  it("a missing target", () => {
    expect(when(goal({ targetAmount: null as unknown as number, openingAmount: 100 }))).toBeNull();
  });
});

describe("the sentences", () => {
  it("S1, S2, S3, word for word", () => {
    expect(achievedSentence({ kind: "on", day: "2026-09-28" })).toBe("Achieved on 28/09/2026");
    expect(achievedSentence({ kind: "fromStart" })).toBe("Achieved from the start");
    expect(achievedSentence({ kind: "undated" })).toBe("Achieved");
  });
});
