// The legal pages in French and Arabic say what the English ones do, piece for piece (docs/plans/arabic.md, part 7): the
// same sections, each with the same paragraphs and lists, the same figures (dates, days, key sizes) and the same links. A
// change to an English page fails here until both translations have it.
import { it, expect, vi, afterEach, describe } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import type { ReactElement } from "react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }));

import DeleteAccountPage from "../app/delete-account/page";
import PrivacyPage from "../app/privacy/page";
import SecurityPage from "../app/security/page";
import TermsPage from "../app/terms/page";
import { ThemeProvider } from "../contexts/ThemeContext";
import { LEGAL_AR } from "../lib/legal/ar";
import { LEGAL_FR } from "../lib/legal/fr";
import { speak } from "../lib/words";
import { AR } from "../lib/words/ar";
import { FR } from "../lib/words/fr";

afterEach(() => { speak("en", {}); cleanup(); });

const PAGES: [string, () => ReactElement][] = [["Privacy", () => <PrivacyPage />], ["Terms", () => <TermsPage />], ["Trust & Security", () => <SecurityPage />], ["account deletion", () => <DeleteAccountPage />]];
const LANGUAGES = [["fr", FR, LEGAL_FR], ["ar", AR, LEGAL_AR]] as const;
const show = (page: () => ReactElement) => render(<ThemeProvider>{page()}</ThemeProvider>);

const figures = (text: string) => (text.replace(/(\d)[,\u202f](?=\d{3})/g, "$1").match(/\d+/g) ?? []).sort();
const links = (el: Element) => [...el.querySelectorAll("a")].map((a) => a.getAttribute("href")).sort();
/** The page's sections, each as its paragraphs and lines: what must be the same in every language. */
const outline = () => [...document.querySelectorAll("section")].map((s) => [...s.querySelectorAll("p, li")].map((part) => ({
  kind: part.tagName, figures: figures(part.textContent ?? ""), links: links(part), code: [...part.querySelectorAll("code")].map((c) => c.textContent),
})));
const headings = () => [...document.querySelectorAll("h1, h2")].map((el) => el.textContent ?? "");

describe.each(PAGES)("%s", (_, page) => {
  it.each(LANGUAGES)("%s has all of it, and its date, and nothing in English", (language, words) => {
    show(page);
    const english = { outline: outline(), headings: headings(), intro: links(document.querySelector("h1")!.parentElement!) };
    expect(english.outline.length).toBeGreaterThan(3);
    cleanup();
    speak(language, words);
    show(page);
    expect(outline()).toEqual(english.outline);
    expect(headings()).toHaveLength(english.headings.length);
    expect(headings().filter((h) => english.headings.includes(h)).filter((h) => !/^(Contact|Questions)$/.test(h))).toEqual([]);
    expect(links(document.querySelector("h1")!.parentElement!)).toEqual(english.intro);
    expect(document.body.textContent).not.toMatch(/Last updated|\*\*|\]\(/);
  });

  it.each(LANGUAGES)("%s says that the English page decides, and opens it and comes back", (language, words, legal) => {
    show(page);
    const english = document.body.textContent!;
    cleanup();
    speak(language, words);
    show(page);
    const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
    expect(document.body.textContent).toContain(legal.englishDecides);
    fireEvent.click(button(legal.readEnglish));
    const shown = document.querySelector('[lang="en"][dir="ltr"]')!;
    expect(shown.textContent!.replace(/[←→]/g, "")).toBe(english.replace(/[←→]/g, ""));
    fireEvent.click(button(legal.readTranslation));
    expect(document.querySelector('[lang="en"]')).toBeNull();
  });
});

it("the day each was last changed is written the language's way", () => {
  speak("fr", FR); show(() => <TermsPage />);
  expect(document.body.textContent).toMatch(/Dernière mise à jour\u00a0: \d{1,2} [a-zéû]+ \d{4}/);
  cleanup();
  speak("ar", AR); show(() => <TermsPage />);
  expect(document.body.textContent).toMatch(/آخر تحديث: \d{1,2} [\u0600-\u06ff ]+ \d{4}/);
});
