// TODO 152, PR B3a (owner, 2026-12-03, addition 1: "One rule, one place"). Whether a goal is achieved, and its percent, are
// decided by goalAchievement and goalPercent (localData.ts) alone, so a rule added there (an entry left out, B3a) holds on
// every screen. This scans every non-test source file under app, components and lib for a comparison that decides it
// elsewhere: a figure against a target ("saved >= target"), a bar filled from saved / target, a percent read as 100.
// Found at B3a's start: the monthly report and My Finances' bar (moved to the rule here), and the two writers of the
// stored date, a contribution and Edit goal (B3b moves them; until then they're listed below as known). The budget's and
// the safety net's own targets are a different rule (a spending figure against a budget), named below.
import { it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const DIRS = ["app", "components", "lib"];

/** A comparison that could decide "achieved" or 100%. */
const PATTERNS = [
  /\b[\w.]+(?:\([^()]*\))?\s*>=\s*[\w.]*\btarget(?:Amount|Num)?\b/, // saved >= target, progress >= g.targetAmount
  /\b[\w.]*\btarget(?:Amount|Num)?\s*<=\s*(?!0\b)[\w.(]/, // target <= saved (not "target <= 0")
  /Math\.min\(\s*100\s*,\s*\(?\s*(?:saved|progress|current)/, // a bar filled from saved / target
  /\b(?:pctComplete|percent|pctShown)\s*(?:>=|===)\s*100\b/, // a percent read as achieved
];

/** The one rule: these functions' bodies are where it's decided. */
const RULE = { file: "lib/localData.ts", functions: ["goalAchievement", "goalPercent"] };

/** Not a goal: a spending figure against the budget's target (computeDashboard's pace and rollover). */
const OTHER_RULES: [string, string][] = [
  ["lib/computeDashboard.ts", "if (spend >= target) {"],
  ["lib/computeDashboard.ts", "return actual >= target ? { kind: \"met\" }"],
];

/** Known until B3b (G2): the two writers of the stored date. B3b points them at goalAchievement and removes them here. */
const UNTIL_B3B: [string, string][] = [
  ["lib/localData.ts", "progress >= g.targetAmount && !g.achievedAt"],
  ["components/EditGoalSheet.tsx", "currentNum >= targetNum ? (g.achievedAt ?? todayISO())"],
];

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name.startsWith(".") ? [] : sourceFiles(p);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name) && !e.name.endsWith(".d.ts") ? [p] : [];
  });
}

/** A source file with its line ends as "\n" (a checkout on Windows has "\r\n"). */
const read = (file: string) => fs.readFileSync(file, "utf8").split(/\r?\n/).join("\n");

/** The body of `export function name(` to its closing brace at the start of a line. */
function bodyOf(src: string, name: string): string {
  const at = src.indexOf(`export function ${name}(`);
  if (at < 0) throw new Error(`${name} not found`);
  const end = src.indexOf("\n}\n", at);
  return src.slice(at, end + 2);
}

it("a goal's achievement and percent are decided only by goalAchievement and goalPercent", () => {
  const found: string[] = [];
  for (const dir of DIRS) {
    for (const file of sourceFiles(path.join(ROOT, dir))) {
      const rel = path.relative(ROOT, file).split(path.sep).join("/");
      let src = read(file);
      if (rel === RULE.file) for (const f of RULE.functions) src = src.replace(bodyOf(src, f), "");
      src.split("\n").forEach((l, i) => { if (PATTERNS.some((p) => p.test(l))) found.push(`${rel}:${i + 1}: ${l.trim()}`); });
    }
  }
  const known = [...OTHER_RULES, ...UNTIL_B3B];
  const unexplained = found.filter((f) => !known.some(([file, text]) => f.startsWith(`${file}:`) && f.includes(text)));
  expect(unexplained).toEqual([]);
  // Each listed exception is still there (a stale one is removed from the list).
  for (const [file, text] of known) expect(found.some((f) => f.startsWith(`${file}:`) && f.includes(text)), `${file}: ${text}`).toBe(true);
});

it("the patterns catch each form found at B3a's start, and the rule's own comparison", () => {
  for (const l of [
    "percent: goalPercent(saved, g.targetAmount, g.targetAmount <= 0 || saved >= g.targetAmount), added };",
    "const pct = target > 0 ? Math.min(100, (saved / target) * 100) : 100;",
    "return g.targetAmount !== null && progress >= g.targetAmount && !g.achievedAt ? x : y;",
    "achievedAt: currentNum === null ? g.achievedAt : currentNum >= targetNum ? (g.achievedAt ?? todayISO()) : undefined,",
    "const done = g.projection.pctComplete >= 100;",
    "if (target <= saved) done();",
  ]) expect(PATTERNS.some((p) => p.test(l)), l).toBe(true);
  const rule = bodyOf(read(path.join(ROOT, RULE.file)), "goalAchievement");
  expect(rule.split("\n").some((l) => PATTERNS.some((p) => p.test(l)))).toBe(true);
  expect(PATTERNS.some((p) => p.test("if (g.targetAmount <= 0) return;"))).toBe(false);
});
