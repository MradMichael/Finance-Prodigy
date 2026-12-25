// What the savings percentage on Home's Budget card is a percentage of (docs/plans/laptop-test-small-fixes.md, 2).
import { it, expect } from "vitest";
import { savingsTargetNote } from "./savingsTargetNote";

it("a shortfall carried over: the target it adds up to, and its two parts", () => {
  expect(savingsTargetNote(600, 1900, "cycle")).toBe("That target is $2,500: $600 for this cycle, plus $1,900 carried over from past cycles.");
});

it("saved ahead: what comes off the target", () => {
  expect(savingsTargetNote(600, -200, "cycle")).toBe("That target is $400: $600 for this cycle, less $200 saved ahead in past cycles.");
});

it("nothing carried, or under half a dollar: no line", () => {
  expect(savingsTargetNote(600, 0, "cycle")).toBeNull();
  expect(savingsTargetNote(600, 0.4, "month")).toBeNull();
  expect(savingsTargetNote(600, -0.4, "month")).toBeNull();
});

it("the parts as shown add up to the total as shown", () => {
  expect(savingsTargetNote(600.4, 1900.4, "month")).toBe("That target is $2,500: $600 for this month, plus $1,900 carried over from past months.");
});
