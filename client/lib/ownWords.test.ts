// The lines changed on the Languages page (ownWords.ts): used in place of ESSA's own on this device, and only when nothing
// is missing from them.
import { it, expect, beforeEach, afterEach } from "vitest";
import { changesAsText, keepOwnWords, muchLonger, readOwnWords, sameLine, sampleOf, usable, withOwnWords, wrongIn, type OwnWords } from "./ownWords";
import { loadWords, speak, t, tn } from "./words";
import { showLanguagesHere, getStoredLanguage, setStoredLanguage } from "./language";
import { FR } from "./words/fr";
import { AR } from "./words/ar";
import { PLACES } from "./words/places";

const NONE: OwnWords = { fr: {}, ar: {} };
const SHORT = "{names} and {last}";
const ENTRIES = Object.keys(FR).find((k) => typeof FR[k] !== "string" && typeof AR[k] !== "string" && k.startsWith("{n} ") && (k.match(/\{/g) ?? []).length === 1)!;

beforeEach(() => localStorage.clear());
afterEach(() => speak("en", {}));

it("a changed line is what the screens say, in its language alone", async () => {
  expect(keepOwnWords({ fr: { Budget: "Mon budget" }, ar: {} })).toBe(true);
  await loadWords("fr");
  expect([t("Budget"), t("Transactions")]).toEqual(["Mon budget", FR.Transactions]);
  await loadWords("ar");
  expect(t("Budget")).toBe(AR.Budget);
  await loadWords("en");
  expect(t("Budget")).toBe("Budget");
});

it("a counted line takes all its forms", async () => {
  const forms = Object.fromEntries(Object.keys(FR[ENTRIES]).map((f) => [f, `${f} {n}`]));
  keepOwnWords({ fr: { [ENTRIES]: forms }, ar: {} });
  await loadWords("fr");
  expect([tn(1, "x", ENTRIES), tn(4, "x", ENTRIES)]).toEqual(["one 1", "other 4"]);
});

it("a line that loses a figure, or isn't ESSA's any more, is ignored", async () => {
  keepOwnWords({ fr: { [SHORT]: "{names} et", "A line that's gone": "Partie", [ENTRIES]: { one: "{n}" } as never, Budget: { one: "B" } as never, Setup: "  " }, ar: {} });
  await loadWords("fr");
  expect(t(SHORT, { names: "A", last: "B" })).toBe("A et B");
  for (const same of ["Budget", "Setup"]) expect(t(same)).toBe(FR[same]);
  expect(withOwnWords("fr", FR)).toBe(FR);
});

it("what's wrong with a line, in words", () => {
  const wrong = (text: string, form = "", english = "{amount} of {target}") => wrongIn(english, form, english, text);
  expect(wrong("{amount} sur {target}")).toEqual([]);
  expect(wrong(" ")).toEqual(["This can't be empty."]);
  expect(wrong("{amount}")).toEqual(["{target} is missing."]);
  expect(wrong("{amount} {amount} {target}")).toEqual(["{amount} is there twice."]);
  expect(wrong("{amont} sur {target}")).toEqual(["{amount} is missing.", "{amont} isn't one of this line's places ({amount}, {target})."]);
  expect(wrong("{amount} sur {target} }")).toEqual(["There's a { or } on its own."]);
  expect(wrong("Un {x}", "", "One")).toEqual(["{x} isn't one of this line's places."]);
  // The number can be a word for one and for two, and nowhere else.
  expect([wrong("une", "one", "{n} entries"), wrong("deux", "two", "{n} entries")]).toEqual([[], []]);
  expect(wrong("des", "few", "{n} entries")).toEqual(["{n} is missing."]);
});

it("every line ESSA has passes its own rules, and sits under a place", () => {
  for (const words of [FR, AR]) expect(Object.keys(words).filter((k) => !usable(k, words[k], words[k]))).toEqual([]);
  expect(Object.keys(AR)).toEqual(Object.keys(FR));
  expect(PLACES.reduce((n, [, lines]) => n + lines, 0)).toBe(Object.keys(FR).length);
  expect(new Set(PLACES.map(([name]) => name)).size).toBe(PLACES.length);
});

it("what the device holds is read with care, and nothing is left behind when nothing is changed", () => {
  for (const bad of ["{", "null", "[]", '"x"', '{"fr":5,"ar":{"Budget":7}}']) {
    localStorage.setItem("essa_own_words_v1", bad);
    expect(readOwnWords()).toEqual(NONE);
  }
  keepOwnWords({ fr: { Budget: "B" }, ar: {} });
  expect(readOwnWords()).toEqual({ fr: { Budget: "B" }, ar: {} });
  keepOwnWords(NONE);
  expect(localStorage.getItem("essa_own_words_v1")).toBeNull();
});

it("the changes as text to send: the English, what it says and what it should say", () => {
  const forms = { ...(FR[ENTRIES] as Record<string, string>), other: "{n} choses" };
  const text = changesAsText({ fr: { Budget: "Mon budget", [ENTRIES]: forms, Gone: "x" }, ar: { Budget: "ميزانيتي" } }, { fr: FR, ar: AR });
  expect(text).toBe([
    "[French] Budget\nBudget\n  -> Mon budget",
    `[French] ${ENTRIES}\nother: ${(FR[ENTRIES] as Record<string, string>).other}\n  -> {n} choses`,
    `[Arabic] Budget\n${AR.Budget}\n  -> ميزانيتي`,
  ].join("\n\n"));
});

it("a line with made-up figures, and one that's much longer", () => {
  expect(sampleOf("fr", "", "{amount} : {percent}, {rate}, {name}, {unheard}")).toBe("42,00\u00a0$ : 12\u00a0%, 89\u00a0500, Netflix, …");
  expect([sampleOf("fr", "one", "{n}"), sampleOf("fr", "other", "{n}")]).toEqual(["1", "5"]);
  expect([sampleOf("ar", "few", "{n}"), sampleOf("ar", "many", "{n}"), sampleOf("ar", "other", "{n}")].map((s) => s.replace(/[\u2068\u2069]/g, ""))).toEqual(["5", "15", "100"]);
  expect([muchLonger("Budget", "Mon budget"), muchLonger("Budget", "Le budget de toute la famille")]).toEqual([false, true]);
  expect([sameLine("a", "a"), sameLine("a", "b"), sameLine({ one: "a", other: "b" }, { one: "a", other: "b" })]).toEqual([true, false, true]);
});

it("the page can show ESSA in a language on this device", () => {
  setStoredLanguage("fr");
  expect(getStoredLanguage()).toBe("en");
  expect(showLanguagesHere()).toBe(true);
  expect(getStoredLanguage()).toBe("fr");
});
