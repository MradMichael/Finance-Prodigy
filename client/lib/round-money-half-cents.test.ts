// Rounding to the cent multiplied by 100 first, and a decimal like 1.005 is stored as 1.00499999..., so 1.005 * 100
// came out as 100.4999... and rounded down: 1.005 gave 1.00, 1.015 gave 1.01 and 0.285 gave 0.28. Half cents now
// round up as written.
import { it, expect } from "vitest";
import { roundMoney } from "./localData";

it("a half cent rounds up as written", () => {
  expect(roundMoney(1.005)).toBe(1.01);
  expect(roundMoney(1.015)).toBe(1.02);
  expect(roundMoney(0.285)).toBe(0.29);
  expect(roundMoney(2.345)).toBe(2.35);
  expect(roundMoney(10.075)).toBe(10.08);
});

it("everything else rounds as before", () => {
  expect(roundMoney(1.004)).toBe(1);
  expect(roundMoney(1.006)).toBe(1.01);
  expect(roundMoney(0.1 + 0.2)).toBe(0.3);
  expect(roundMoney(1234567.891)).toBe(1234567.89);
  expect(roundMoney(0)).toBe(0);
  expect(roundMoney(-2.5)).toBe(-2.5);
  expect(roundMoney(-1.006)).toBe(-1.01);
});

it("a negative half cent rounds toward zero, as Math.round always has", () => {
  expect(roundMoney(-1.005)).toBe(-1);
  expect(roundMoney(-0.285)).toBe(-0.28);
});

it("odd inputs stay as they were", () => {
  expect(Number.isNaN(roundMoney(Number.NaN))).toBe(true);
  expect(roundMoney(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
  expect(roundMoney(1e-7)).toBe(0);
});
