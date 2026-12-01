// TODO 150 (AUDIT 2.4.201; owner, 2026-12-01): one way to read an amount box. A lone "." read as not-a-number and was saved.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parseAmount, settleAmount } from "./amount";
import { buildQuickRecurring } from "./localData";

describe("what an amount box holds", () => {
  it.each([
    ["0", 0], ["5", 5], ["5.", 5], [".5", 0.5], ["0.", 0], ["46.80", 46.8], ["1,234.50", 1234.5], ["1,234,567.50", 1_234_567.5], ["895,000", 895_000], ["-5", -5], ["-.5", -0.5], ["  7 ", 7],
  ])("%j is %d", (text, n) => { expect(parseAmount(text)).toBe(n); });

  it.each(["", " ", ".", "-", "-.", ",", ",.", "abc", "NaN", "Infinity", "-Infinity", "9".repeat(309), "-" + "9".repeat(309)])("%j isn't a number", (text) => {
    expect(parseAmount(text)).toBeNull();
  });
});

describe("what a box is left with", () => {
  it.each([["", ""], [".", ""], ["-", ""], ["abc", ""], ["0", "0"], [".5", ".5"], ["5.", "5."], ["9,99", "9,99"], ["1000", "1000"], ["1000.01", "1000"], ["1,001", "1000"], ["9".repeat(309), "1000"]])("%j: %j", (text, left) => {
    expect(settleAmount(text, 1000)).toBe(left);
  });
  it.each([["-5", "-5"], ["-1000", "-1000"], ["-1001", "-1000"], ["-" + "9".repeat(309), "-1000"], ["-", ""]])("a minus allowed, %j: %j", (text, left) => {
    expect(settleAmount(text, 1000, true)).toBe(left);
  });
});

it("\"Make it recurring\" from an entry: nothing for an amount that isn't a number", () => {
  for (const t of [".", "", "9".repeat(309)]) expect(buildQuickRecurring("Tea", t, "USD", "WANTS", "")).toBeNull();
  expect(buildQuickRecurring("Tea", "1,250.50", "USD", "WANTS", "")!.amount).toBe(1250.5);
});

// Every amount box, so a new one can't read the old way. Each file of the screens, and the code they call.
const CLIENT = path.join(__dirname, "..");
function files(dir: string): string[] {
  return fs.readdirSync(path.join(CLIENT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []);
}
/** The code, without its comments (a comment may name the old way). */
const code = (f: string) => fs.readFileSync(path.join(CLIENT, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const READS = /\bparseFloat\b|\.valueAsNumber\b/;

describe("nothing reads an amount any other way", () => {
  it("the screens and forms: none", () => {
    expect([...files("app"), ...files("components"), ...files("contexts")].filter((f) => READS.test(code(f)))).toEqual([]);
  });
  it("the code they call: the shared reader, and the statement's own (it reads a printed column, checked first)", () => {
    expect(files("lib").filter((f) => READS.test(code(f)))).toEqual(["lib/amount.ts", "lib/statementImport/neoBankAudiParser.ts"]);
  });
  it("the check sees a read when there is one", () => {
    expect(READS.test("const n = parseFloat(value);")).toBe(true);
    expect(READS.test("const n = e.target.valueAsNumber;")).toBe(true);
  });
});
