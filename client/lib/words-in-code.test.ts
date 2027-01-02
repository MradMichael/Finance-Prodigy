// Every sentence given to t, tn, tx or later has its French and its Arabic, and is asked for while a screen renders, not as a file
// loads, when the words aren't here yet (docs/plans/arabic.md, part 2). Read from the source with TypeScript's own parser.
import { it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { FR } from "./words/fr";
import { AR } from "./words/ar";
import type { Words } from "./words";

const ROOT = path.join(__dirname, "..");
function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return /\.tsx?$/.test(e.name) && !/\.(test|fixture)\./.test(e.name) ? [p] : [];
  });
}

interface Found { key: string; slots: string[]; counted: boolean }
const slotsOf = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();

/** The sentences a source asks for, and what's wrong with how it asks. */
function read(name: string, text: string): { found: Found[]; wrong: string[] } {
  const found: Found[] = [], wrong: string[] = [];
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const asks = new Set<string>();
  for (const s of file.statements) {
    if (!ts.isImportDeclaration(s) || !/(^|\/)words$/.test((s.moduleSpecifier as ts.StringLiteral).text)) continue;
    const named = s.importClause?.namedBindings;
    if (named && ts.isNamedImports(named)) for (const e of named.elements) if (/^(t|tn|tx|later)$/.test(e.name.text)) asks.add(e.name.text);
  }
  const visit = (node: ts.Node, rendering: boolean): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && asks.has(node.expression.text)) {
      const fn = node.expression.text;
      const at = `${name}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
      const texts = fn === "tn" ? [node.arguments[1], node.arguments[2]] : [node.arguments[0]];
      if (!rendering && fn !== "later") wrong.push(`${at} asks as the file loads`);
      if (texts.every((a) => a !== undefined && ts.isStringLiteralLike(a))) {
        const key = (texts[texts.length - 1] as ts.StringLiteral).text;
        found.push({ key, slots: slotsOf(key), counted: fn === "tn" });
      } else wrong.push(`${at} isn't a plain sentence`);
    }
    node.forEachChild((c) => visit(c, rendering || ts.isFunctionLike(node)));
  };
  visit(file, false);
  return { found, wrong };
}

const all = ["app", "components", "contexts", "lib"].flatMap((d) => sources(path.join(ROOT, d)))
  .map((f) => read(path.relative(ROOT, f).split(path.sep).join("/"), fs.readFileSync(f, "utf8")));
const found = all.flatMap((r) => r.found);

it("reads the code as it should", () => {
  const src = `import { later, t, tn } from "../lib/words";\nconst A = t("Early");\nfunction B() { return [t("Now {x}"), tn(1, "{n} day", "{n} days"), t(A)]; }\nconst C = later("Kept");`;
  const r = read("x.ts", src);
  expect(r.found.map((f) => f.key)).toEqual(["Early", "Now {x}", "{n} days", "Kept"]);
  expect(r.wrong).toEqual(["x.ts:2 asks as the file loads", "x.ts:3 isn't a plain sentence"]);
  expect(read("y.ts", `const t = (s: string) => s; t("Not a word");`).found).toEqual([]);
});

it("every sentence is asked for plainly, while a screen renders", () => {
  expect(all.flatMap((r) => r.wrong)).toEqual([]);
  expect(found.length).toBeGreaterThan(0);
});

it("a sentence isn't both counted and not", () => {
  const counted = new Set(found.filter((f) => f.counted).map((f) => f.key));
  expect(found.filter((f) => !f.counted && counted.has(f.key)).map((f) => f.key)).toEqual([]);
});

it.each<[string, Words, Intl.LDMLPluralRule[]]>([
  ["French", FR, ["one", "other"]], ["Arabic", AR, ["one", "two", "few", "many", "other"]],
])("%s has every sentence and no other, each with the same parts", (_, words, forms) => {
  const wanted = new Map(found.map((f) => [f.key, f]));
  expect([...wanted.keys()].filter((k) => !(k in words)).sort()).toEqual([]);
  expect(Object.keys(words).filter((k) => !wanted.has(k)).sort()).toEqual([]);
  const wrong: string[] = [];
  for (const [key, its] of Object.entries(words)) {
    const { slots, counted } = wanted.get(key)!;
    if (counted === (typeof its === "string")) { wrong.push(`${key}: ${counted ? "needs its forms" : "has forms"}`); continue; }
    for (const [form, text] of typeof its === "string" ? [["", its]] : Object.entries(its)) {
      // "one entry" and "two entries" can be words alone in Arabic; every other form says the number.
      const may = (s: string) => s === "n" && /^(zero|one|two)$/.test(form);
      const has = slotsOf(text);
      if (text.trim() === "" || has.some((s) => !slots.includes(s)) || slots.some((s) => !has.includes(s) && !may(s))) wrong.push(`${key} ${form}: ${text}`);
    }
    if (typeof its !== "string") for (const f of forms) if (!its[f]) wrong.push(`${key}: no "${f}"`);
  }
  expect(wrong).toEqual([]);
});
