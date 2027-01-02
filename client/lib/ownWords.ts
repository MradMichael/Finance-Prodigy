// The lines the owner changed on the Languages page (docs/plans/arabic.md, part 3b): kept on this device beside the language,
// and used in place of ESSA's own French or Arabic. A changed line that breaks a rule below is ignored and the original shows,
// so an edit can't leave a figure out of a sentence.
import type { Words } from "./words";

export type Spoken = "fr" | "ar";
export type Line = Words[string];
export type OwnWords = Record<Spoken, Record<string, Line>>;

const KEY = "essa_own_words_v1";

const isLine = (x: unknown): x is Line =>
  typeof x === "string" || (typeof x === "object" && x !== null && !Array.isArray(x) && Object.values(x).every((v) => typeof v === "string"));
/** What of this can be a line: anything else a device or a server holds is dropped. */
export const linesOf = (x: unknown): Record<string, Line> =>
  typeof x === "object" && x !== null ? Object.fromEntries(Object.entries(x).filter((e): e is [string, Line] => isLine(e[1]))) : {};

export function readOwnWords(): OwnWords {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Record<Spoken, unknown>> | null;
    return { fr: linesOf(kept?.fr), ar: linesOf(kept?.ar) };
  } catch { return { fr: {}, ar: {} }; }
}

/** False when the device wouldn't keep them. */
export function keepOwnWords(own: OwnWords): boolean {
  try {
    if (Object.keys(own.fr).length + Object.keys(own.ar).length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(own));
    return true;
  } catch { return false; }
}

/** A line's texts by form; a line that isn't counted has one, under "". */
export const formsOf = (line: Line): [string, string][] => (typeof line === "string" ? [["", line]] : Object.entries(line) as [string, string][]);

const count = (text: string, place: string) => text.split(`{${place}}`).length - 1;
const placesIn = (text: string) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))];

/** What's wrong with one text of a line, in words for the page; empty when it can be used. */
export function wrongIn(english: string, form: string, original: string, text: string): string[] {
  if (text.trim() === "") return ["This can't be empty."];
  const wanted = placesIn(english);
  const wrong: string[] = [];
  for (const p of wanted) {
    const n = count(text, p);
    // "One entry" and "two entries" can be words alone; every other form says the number.
    if (n === 0 && !(p === "n" && /^(zero|one|two)$/.test(form))) wrong.push(`{${p}} is missing.`);
    if (n > Math.max(1, count(english, p), count(original, p))) wrong.push(`{${p}} is there ${n === 2 ? "twice" : `${n} times`}.`);
  }
  for (const p of placesIn(text)) if (!wanted.includes(p)) wrong.push(`{${p}} isn't one of this line's places${wanted.length ? ` (${wanted.map((w) => `{${w}}`).join(", ")})` : ""}.`);
  if (/[{}]/.test(text.replace(/\{\w+\}/g, ""))) wrong.push("There's a { or } on its own.");
  return wrong;
}

/** Whether a changed line can stand in for the original: the same forms, each of them right. */
export function usable(english: string, original: Line | undefined, line: Line): boolean {
  if (original === undefined || typeof original !== typeof line) return false;
  const its = new Map(formsOf(line));
  return its.size === formsOf(original).length && formsOf(original).every(([form, text]) => its.has(form) && wrongIn(english, form, text, its.get(form)!).length === 0);
}

/** Lines that can't stand in for ESSA's own are left out: one with a figure missing, or whose English has changed since. */
export function laidOver(words: Words, lines: Record<string, Line>): Words {
  const right = Object.entries(lines).filter(([english, line]) => Object.prototype.hasOwnProperty.call(words, english) && usable(english, words[english], line));
  return right.length === 0 ? words : { ...words, ...Object.fromEntries(right) };
}

/** A language's words with this device's changes in them. */
export const withOwnWords = (language: Spoken, words: Words): Words => laidOver(words, readOwnWords()[language]);

export const sameLine = (a: Line, b: Line): boolean => JSON.stringify(formsOf(a)) === JSON.stringify(formsOf(b));

const NAMES: Record<Spoken, string> = { fr: "French", ar: "Arabic" };
/** The changes as text to copy: each English line, what ESSA says and what it should say. */
export function changesAsText(own: OwnWords, words: Record<Spoken, Words>): string {
  const blocks = (["fr", "ar"] as const).flatMap((language) => Object.entries(own[language])
    .filter(([english]) => words[language][english] !== undefined)
    .map(([english, line]) => {
      const was = new Map(formsOf(words[language][english]));
      const lines = formsOf(line).filter(([form, text]) => was.get(form) !== text)
        .map(([form, text]) => `${form ? `${form}: ` : ""}${was.get(form)}\n  -> ${text}`);
      return `[${NAMES[language]}] ${english}\n${lines.join("\n")}`;
    }));
  return blocks.join("\n\n");
}

const SAMPLES: Record<string, string> = {
  amount: "$42.00", total: "$500.00", target: "$500.00", past: "$30.00", own: "$470.00", needed: "$120.00", dollars: "$60.00", income: "$2,000.00", zero: "$0.00", rest: "$80.00",
  name: "Netflix", names: "Netflix, Spotify", card: "Visa •••• 4821", date: "05/01/2027", deleted: "05/01/2027", day: "27", percent: "12%", rate: "89,500", currency: "USD", code: "EUR", codes: "EUR",
  range: "27 Dec – 26 Jan", cycle: "27 Dec – 26 Jan", beforeRange: "27 Nov – 26 Dec",
};
const inFrench = (v: string) => (v.startsWith("$") ? `${v.slice(1).replace(",", "\u00a0").replace(".", ",")}\u00a0$` : v.replace(/%$/, "\u00a0%").replace(/^(\d+),(\d{3})$/, "$1\u00a0$2"));
const COUNTS: Record<string, number> = { zero: 0, one: 1, two: 2, few: 5, many: 15, other: 100 };
/** The text with made-up figures in its places. French counts "other" from 2. */
export function sampleOf(language: Spoken, form: string, text: string): string {
  const n = form === "other" && language === "fr" ? 5 : COUNTS[form] ?? 3;
  return text.replace(/\{(\w+)\}/g, (_, p: string) => { const v = p === "n" ? String(n) : SAMPLES[p] ?? "…"; return language === "ar" ? `\u2068${v}\u2069` : inFrench(v); });
}

/** Much longer than the original: it may not fit where it shows. */
export const muchLonger = (original: string, text: string): boolean => text.length > original.length * 1.4 && text.length - original.length > 8;
