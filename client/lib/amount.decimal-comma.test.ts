// A comma typed as the decimal mark (owner, 18 Dec 2026: "Fix the comma bug now"; plan docs/plans/decimal-comma.md).
// Phones set to a French or Arabic region put a comma on the decimal keypad; "12,50" was read as 1250.
import { describe, it, expect } from "vitest";
import { parseAmount, settleAmount, overLimit, withDecimalPoint } from "./amount";

describe("a comma as the decimal mark", () => {
  it.each([
    ["12,50", 12.5], ["0,92", 0.92], ["0,925", 0.925], ["1,5", 1.5], ["9,99", 9.99], ["12,", 12], [",5", 0.5],
    ["1,2345", 1.2345], ["-1,5", -1.5], [" 7,5 ", 7.5], ["1234,56", 1234.56], ["1,234,56", 1234.56],
  ])("%j is %d", (text, n) => { expect(parseAmount(text)).toBe(n); });
});

describe("commas that group thousands still do", () => {
  it.each([
    ["1,000", 1000], ["1,500", 1500], ["89,500", 89_500], ["895,000", 895_000], ["1,234,567", 1_234_567], ["-1,000", -1000],
    ["1,234.50", 1234.5], ["1,234,567.50", 1_234_567.5],
  ])("%j is %d", (text, n) => { expect(parseAmount(text)).toBe(n); });
});

describe("the text with a point in place of a decimal comma", () => {
  it.each([
    ["12,50", "12.50"], ["12,", "12."], [",5", ".5"], ["0,92", "0.92"], ["1,000", "1000"], ["1,234.50", "1234.50"],
    ["1,234,56", "1234.56"], ["12.30", "12.30"], ["", ""], [",", "."],
  ])("%j: %j", (text, out) => { expect(withDecimalPoint(text)).toBe(out); });
});

describe("limits read it the same way", () => {
  it("\"12,50\" is under a limit of 1000", () => {
    expect(overLimit("12,50", 1000)).toBe(false);
    expect(settleAmount("12,50", 1000)).toBe("12,50");
  });
  it("\"1,500\" is over it", () => {
    expect(overLimit("1,500", 1000)).toBe(true);
  });
});
