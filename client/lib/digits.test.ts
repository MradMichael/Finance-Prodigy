// Arabic digits in the amount boxes (owner, 1 Jan 2027: "Build the fix"; plan docs/plans/arabic.md, part 1). "12٫50", with
// the Arabic decimal mark, was read as 1250, and "١٢٥" as nothing.
import { describe, it, expect } from "vitest";
import { plainDigits, plainNumber } from "./digits";
import { parseAmount, overLimit } from "./amount";

describe("the text with plain digits and marks", () => {
  it.each([
    ["١٢٥", "125"], ["٠١٢٣٤٥٦٧٨٩", "0123456789"], ["۰۱۲۳۴۵۶۷۸۹", "0123456789"], ["١٢٫٥٠", "12.50"], ["12٫50", "12.50"],
    ["١٬٢٥٠", "1,250"], ["١٢،٥", "12,5"], ["-٥", "-5"], ["\u200F١٢\u200F", "12"], ["12.50", "12.50"], ["1,250", "1,250"], ["", ""],
  ])("%j: %j", (text, out) => { expect(plainNumber(text)).toBe(out); });
  it("digits alone: every other character stays", () => {
    expect(plainDigits("١٢/٠٣/٢٠٢٧")).toBe("12/03/2027");
    expect(plainDigits("١٢٫٥")).toBe("12٫5");
  });
});

describe("an amount typed in Arabic digits", () => {
  it.each([
    ["١٢٥", 125], ["۱۲۵", 125], ["١٢٫٥٠", 12.5], ["12٫50", 12.5], ["٠٫٩٢", 0.92], ["١٬٢٥٠", 1250], ["١٬٢٥٠٫٧٥", 1250.75],
    ["١٬٢٥٠٬٠٠٠", 1_250_000], ["٨٩٬٥٠٠", 89_500], ["١٢،٥٠", 12.5], ["١25", 125], ["-٣٫٧٥", -3.75], ["\u200F١٢٥", 125],
  ])("%j is %d", (text, n) => { expect(parseAmount(text)).toBe(n); });
  it.each(["٫", "٬", "،", "-", "ليرة"])("%j isn't a number", (text) => { expect(parseAmount(text)).toBeNull(); });
  it("a limit reads it the same way", () => {
    expect(overLimit("١٢٫٥٠", 1000)).toBe(false);
    expect(overLimit("١٬٥٠٠", 1000)).toBe(true);
  });
});
