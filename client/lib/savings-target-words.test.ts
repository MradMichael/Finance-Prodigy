// What Log an entry says under its savings target (docs/plans/savings-target-words.md).
import { it, expect } from "vitest";
import { savingsTargetWords } from "./savingsTargetNote";

it("nothing carried over: the percentage and the income it's a share of", () => {
  expect(savingsTargetWords(20, 2000, 400, 0, "cycle")).toEqual({ total: 400, words: "20% of this cycle's $2,000 income." });
});

it("a gift is in that income", () => {
  expect(savingsTargetWords(20, 2300, 460, 0, "month")).toEqual({ total: 460, words: "20% of this month's $2,300 income." });
});

it("a shortfall carried over: this cycle's part, and what past ones add", () => {
  expect(savingsTargetWords(20, 2300, 460, 100, "cycle"))
    .toEqual({ total: 560, words: "20% of this cycle's $2,300 income is $460, plus $100 carried over from past cycles." });
});

it("saved ahead: what comes off, never below zero", () => {
  expect(savingsTargetWords(20, 2000, 400, -60, "cycle"))
    .toEqual({ total: 340, words: "20% of this cycle's $2,000 income is $400, less $60 saved ahead in past cycles." });
  expect(savingsTargetWords(20, 2000, 400, -900, "cycle").total).toBe(0);
});

it("whole dollars, and the parts as shown add up to the total as shown", () => {
  expect(savingsTargetWords(20, 2002.4, 400.48, 100.4, "month"))
    .toEqual({ total: 500, words: "20% of this month's $2,002 income is $400, plus $100 carried over from past months." });
  expect(savingsTargetWords(20, 2000, 400, 0.4, "month").words).toBe("20% of this month's $2,000 income.");
});
