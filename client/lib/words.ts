// The words on the screens (docs/plans/arabic.md, part 2). The English sentence stays in the code and is also the key to its
// French and Arabic, so English reads as it's written and a sentence with no translation yet shows in English.
//
//   t("Bills still due")
//   t("Your plan is {amount} short this cycle.", { amount })
//   tn(count, "{n} entry", "{n} entries")
//   tx("{amount} left", { amount: <b>{amount}</b> })    a sentence with an element in it
//
// Call them while a screen renders or an event is handled, never as a file loads: the words arrive after the code
// (components/LanguageGate.tsx). words-in-code.test.ts checks that, and that both languages have every sentence.
import { Fragment, createElement, type ReactNode } from "react";
import type { Language } from "./language";

/** One sentence, or one for each form a count takes (Arabic has six). */
export type Words = Readonly<Record<string, string | Readonly<Partial<Record<Intl.LDMLPluralRule, string>>>>>;
type Value = string | number;

let language: Language = "en";
let words: Words = {};
let rules = new Intl.PluralRules("en");

export function currentLanguage(): Language { return language; }

export function speak(next: Language, its: Words): void {
  language = next;
  words = its;
  rules = new Intl.PluralRules(next);
}

const SLOT = /\{(\w+)\}/g;
const fill = (text: string, values?: Readonly<Record<string, Value>>) =>
  values ? text.replace(SLOT, (slot, name: string) => (name in values ? String(values[name]) : slot)) : text;
const own = (key: string) => (Object.prototype.hasOwnProperty.call(words, key) ? words[key] : undefined);

/** French puts a space before ; : ! ? and inside « », which must never be left alone at a line's end. */
const spaced = (text: string) => (language === "fr" ? text.replace(/ ([;:!?»])/g, "\u00a0$1").replace(/« /g, "«\u00a0") : text);

const sentence = (text: string): string => {
  const its = own(text);
  return typeof its === "string" ? spaced(its) : text;
};

export function t(text: string, values?: Readonly<Record<string, Value>>): string {
  return fill(sentence(text), values);
}

/** A sentence with a count, `{n}`. Kept under its plural. */
export function tn(n: number, one: string, other: string, values?: Readonly<Record<string, Value>>): string {
  const its = own(other);
  const text = its === undefined ? (n === 1 ? one : other) : spaced(typeof its === "string" ? its : its[rules.select(n)] ?? its.other ?? other);
  return fill(text, { n, ...values });
}

/** As `t`, with elements in the sentence, in the order its language puts them. */
export function tx(text: string, values: Readonly<Record<string, ReactNode>>): ReactNode {
  const parts = sentence(text).split(SLOT);
  return createElement(Fragment, null, ...parts.map((part, i) => (i % 2 === 0 ? part : part in values ? values[part] : `{${part}}`)));
}

/** The words of a language, as a file of their own, so an English screen never downloads them. */
export async function loadWords(next: Language): Promise<void> {
  if (next === "en") { speak("en", {}); return; }
  const its: Words = next === "fr" ? (await import("./words/fr")).FR : (await import("./words/ar")).AR;
  speak(next, its);
}
