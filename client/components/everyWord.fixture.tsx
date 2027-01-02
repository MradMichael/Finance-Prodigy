// For the tests that read whole screens in French and Arabic (docs/plans/arabic.md, part 3).
import { expect } from "vitest";
import type { ReactElement } from "react";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { ThemeProvider } from "../contexts/ThemeContext";
import { speak } from "../lib/words";
import { FR } from "../lib/words/fr";
import { AR } from "../lib/words/ar";
import { leftInEnglish, leftUnfilled } from "../lib/everyWord.fixture";

/** Everything on the page a person can read or hear. */
export function everyText(): string[] {
  const all: string[] = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) if (!/^(STYLE|SCRIPT)$/.test(walk.currentNode.parentElement?.tagName ?? "")) all.push(walk.currentNode.textContent ?? "");
  for (const el of document.body.querySelectorAll("[aria-label],[title],[placeholder],[alt]"))
    for (const a of ["aria-label", "title", "placeholder", "alt"]) all.push(el.getAttribute(a) ?? "");
  return all.filter((s) => s.trim() !== "");
}

type Shown = Record<"en" | "fr" | "ar", string[]>;
const start = (language: keyof Shown, draw: () => ReactElement) => {
  speak(language, language === "fr" ? FR : language === "ar" ? AR : {});
  render(<ThemeProvider>{draw()}</ThemeProvider>);
};
const end = () => { const all = everyText(); cleanup(); return all; };
function compare(shown: Shown) {
  expect(shown.en.length).toBeGreaterThan(0);
  for (const language of ["fr", "ar"] as const) {
    expect({ language, inEnglish: leftInEnglish(language, shown[language], shown.en) }).toEqual({ language, inEnglish: [] });
    expect({ language, unfilled: leftUnfilled(shown[language]) }).toEqual({ language, unfilled: [] });
  }
}

/** Draws it in each language and says what's wrong. `open` presses what hides more of it. */
export function checkEach(draw: () => ReactElement, open?: () => void) {
  const shown = (language: keyof Shown) => { start(language, draw); open?.(); return end(); };
  compare({ en: shown("en"), fr: shown("fr"), ar: shown("ar") });
}
/** As `checkEach`, where more of it comes after a wait. */
export async function checkEachAfter(draw: () => ReactElement, open: () => Promise<void>) {
  const shown = async (language: keyof Shown) => { start(language, draw); await open(); return end(); };
  compare({ en: await shown("en"), fr: await shown("fr"), ar: await shown("ar") });
}
/** Presses every closed part open. */
export const openAll = () => { for (const b of document.querySelectorAll<HTMLElement>("button[aria-expanded='false']")) fireEvent.click(b); };
/** A button that starts with this sign, in any language. */
export const press = (sign: string) => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent!.startsWith(sign)); if (!b) throw new Error(`no button ${sign}`); fireEvent.click(b); };
/** The button, or the nth of them, that says this English sentence in the language on the screen: in its text or its name. */
export const pressWord = (english: string, nth = 0) => {
  const said = [english, FR[english], AR[english]].filter((w): w is string => typeof w === "string");
  const found = [...document.querySelectorAll("button")].filter((b) => said.some((w) => b.textContent!.trim() === w || b.getAttribute("aria-label") === w || b.textContent!.trim().endsWith(` ${w}`)));
  if (!found[nth]) throw new Error(`no button ${english}`);
  fireEvent.click(found[nth]);
};
/** What a place outside the screens says (a list of messages, say), read in each language. */
export function checkWords(say: () => string[]) {
  const shown = (language: keyof Shown) => { speak(language, language === "fr" ? FR : language === "ar" ? AR : {}); return say(); };
  compare({ en: shown("en"), fr: shown("fr"), ar: shown("ar") });
}
