// The screens turn around for Arabic by themselves only while none of them names a side (docs/plans/arabic.md, part 2): ms- and
// text-start follow the language, ml- and text-left don't. Read from the source, as jsdom lays nothing out.
import { it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(__dirname, "..");
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(dir, e.name)] : []);

const CLASS = /(?<![\w\-/$.])(?:[a-z-]+:)*-?(?:m[lr]|p[lr]|left|right|border-[lr]|rounded-(?:[lr]|[tb][lr])|scroll-[mp][lr]|float-(?:left|right))-(?:\d[\d./]*|auto|\[[^\]]+\])(?=[\s"'`}]|$)|(?<![\w-])(?:text|float)-(?:left|right)(?=[\s"'`}]|$)/g;
const STYLE = /\b(?:margin|padding|border)(?:Left|Right)\w*:|textAlign: "(?:left|right)"|[{,] (?:left|right): (?!-?\d+, (?:left|bottom))/g;
// The same on both sides, or a side that shouldn't turn.
const KEPT: Record<string, string[]> = {
  "components/form/Field.tsx": ["right-2", "paddingRight:"], // a password and its Show button: typed left to right
};
const sides = (src: string) => src.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l)).flatMap((l) => {
  const line = l.replace(/ \/\/ .*/, "").replace(/left-1\/2 -translate-x-1\/2/g, ""); // the middle is the middle
  return [...(line.match(/"[^"]*"|`[^`]*`/g) ?? []).flatMap((s) => s.match(CLASS) ?? []), ...(line.match(STYLE) ?? [])];
});

it("knows a side when it sees one", () => {
  expect(sides(`<p className="ml-2 md:right-4 text-left -mr-1 ms-2 text-end" />`)).toEqual(["ml-2", "md:right-4", "text-left", "-mr-1"]);
  expect(sides(`<p style={{ borderLeft: a, left: on ? 1 : 2 }} className="left-1/2 -translate-x-1/2" />`)).toEqual(["borderLeft:", ", left: "]);
  expect(sides(`const s = "what's left-over"; // ml-2`)).toEqual([]);
});

it("no screen names a side", () => {
  const found = ["app", "components", "contexts"].flatMap((d) => files(path.join(ROOT, d)))
    .map((f) => [path.relative(ROOT, f).split(path.sep).join("/"), fs.readFileSync(f, "utf8")] as const)
    .filter(([f]) => !f.startsWith("app/admin/"))
    .map(([f, src]) => [f, sides(src).filter((s) => !(KEPT[f] ?? []).includes(s))] as const)
    .filter(([, s]) => s.length > 0);
  expect(found).toEqual([]);
});

it("what shouldn't turn doesn't: figures, dates, passwords and charts", () => {
  const css = fs.readFileSync(path.join(ROOT, "app/globals.css"), "utf8");
  for (const part of ["input[inputmode]", 'input[type="password"]', ".dmy-field", ".recharts-responsive-container"]) expect(css).toContain(part);
});
