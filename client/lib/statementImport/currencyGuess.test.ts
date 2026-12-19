// DD-15, part A (docs/plans/refuse-lira-statement.md): a statement whose middle purchase is 5,000 or more is in lira.
//
// Perturbations (each turns a test here red): the mean instead of the median; a threshold of 50,000; true for no rows.
import { describe, it, expect } from "vitest";
import { looksLikeLiraStatement } from "./currencyGuess";

const rows = (amounts: number[]) => amounts.map((amount, i) => ({ date: "2026-07-07", description: `row ${i}`, amount }));
const DOLLARS = [5.95, 15.23, 46.8, 12.5, 3.75, 28.4, 9.99];

describe("looksLikeLiraStatement", () => {
  it("dollar purchases: no", () => {
    expect(looksLikeLiraStatement(rows(DOLLARS))).toBe(false);
  });
  it("the same purchases in lira, at 89,500: yes", () => {
    expect(looksLikeLiraStatement(rows(DOLLARS.map((d) => Math.round(d * 89_500))))).toBe(true);
  });
  it("dollar purchases with one $6,000 payment: still no (the median, not the mean)", () => {
    expect(looksLikeLiraStatement(rows([...DOLLARS, 6_000]))).toBe(false);
  });
  it("the threshold: a middle purchase of 5,000 is lira, 4,999.99 isn't", () => {
    expect(looksLikeLiraStatement(rows([5_000, 5_000, 5_000]))).toBe(true);
    expect(looksLikeLiraStatement(rows([4_999.99, 4_999.99, 4_999.99]))).toBe(false);
  });
  it("an even count takes the middle two's average", () => {
    expect(looksLikeLiraStatement(rows([10, 9_000, 20_000, 30_000]))).toBe(true);   // middle (9,000 + 20,000) / 2
    expect(looksLikeLiraStatement(rows([10, 20, 9_000, 30_000]))).toBe(false);     // middle (20 + 9,000) / 2
  });
  it("no purchases: no", () => {
    expect(looksLikeLiraStatement([])).toBe(false);
  });
});
