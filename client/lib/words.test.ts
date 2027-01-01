// Wording in another language (docs/plans/arabic.md, part 2): English as written until a translation is there, a count in the
// form its language needs, and the parts of a sentence in its language's own order.
import { describe, it, expect, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { backward, currentLanguage, loadWords, onward, speak, t, tn } from "./words";
import { tx } from "../components/words";

afterEach(() => speak("en", {}));
const html = (node: React.ReactNode) => renderToStaticMarkup(createElement("p", null, node));

describe("English", () => {
  it("is the sentence in the code", () => {
    expect(t("Bills still due")).toBe("Bills still due");
    expect(t("Your plan is {amount} short.", { amount: "$75" })).toBe("Your plan is $75 short.");
  });
  it("has one form for one and one for the rest", () => {
    expect([0, 1, 2].map((n) => tn(n, "{n} entry", "{n} entries"))).toEqual(["0 entries", "1 entry", "2 entries"]);
  });
  it("leaves a name it isn't given, and braces a person typed, alone", () => {
    expect(t("Goal: {name}", { name: "{amount}" })).toBe("Goal: {amount}");
    expect(t("{a} and {b}", { a: 1 })).toBe("1 and {b}");
  });
});

describe("another language", () => {
  it("gives its sentence, with the parts where it puts them", () => {
    speak("fr", { "Your plan is {amount} short.": "Il manque {amount} à votre plan." });
    expect(t("Your plan is {amount} short.", { amount: "75 $" })).toBe("Il manque 75 $ à votre plan.");
  });
  it("shows English for a sentence it doesn't have", () => {
    speak("fr", {});
    expect([t("Save"), t("constructor"), tn(1, "{n} entry", "{n} entries")]).toEqual(["Save", "constructor", "1 entry"]);
  });
  it("French counts zero as one", () => {
    speak("fr", { "{n} entries": { one: "{n} opération", other: "{n} opérations" } });
    expect([0, 1, 2].map((n) => tn(n, "{n} entry", "{n} entries"))).toEqual(["0 opération", "1 opération", "2 opérations"]);
  });
  it("Arabic has six forms", () => {
    speak("ar", { "{n} entries": { zero: "لا عمليات", one: "عملية واحدة", two: "عمليتان", few: "{n} عمليات", many: "{n} عملية", other: "{n} عملية." } });
    expect([0, 1, 2, 3, 10, 11, 99, 100, 103].map((n) => tn(n, "{n} entry", "{n} entries"))).toEqual(
      ["لا عمليات", "عملية واحدة", "عمليتان", "3 عمليات", "10 عمليات", "11 عملية", "99 عملية", "100 عملية.", "103 عمليات"]);
  });
  it("keeps French's space with its mark, and a person's own text as typed", () => {
    speak("fr", { "Delete {name}?": "Supprimer « {name} » ?" });
    expect(t("Delete {name}?", { name: "a ?" })).toBe("Supprimer «\u00a0a ?\u00a0»\u00a0?");
  });
});

it("a name inside an Arabic sentence is held apart; a figure already is", () => {
  speak("ar", { "{name} is due: {amount}": "{name} مستحق: {amount}" });
  expect(t("{name} is due: {amount}", { name: "Gym (LAU)", amount: "\u2066-$5\u2069" })).toBe("\u2068Gym (LAU)\u2069 مستحق: \u2066-$5\u2069");
});

it("arrows go the way the language reads", () => {
  expect([onward(), backward()]).toEqual(["→", "←"]);
  speak("fr", {}); expect([onward(), backward()]).toEqual(["→", "←"]);
  speak("ar", {}); expect([onward(), backward()]).toEqual(["←", "→"]);
});

it("a sentence with an element in it", () => {
  const amount = createElement("b", null, "$5");
  expect(html(tx("{amount} left", { amount }))).toBe("<p><b>$5</b> left</p>");
  speak("fr", { "{amount} left": "Il reste {amount}" });
  expect(html(tx("{amount} left", { amount }))).toBe("<p>Il reste <b>$5</b></p>");
});

it("loads a language, and goes back to English", async () => {
  await loadWords("ar");
  expect([currentLanguage(), t("Language")]).toEqual(["ar", "اللغة"]);
  await loadWords("fr");
  expect([currentLanguage(), t("Language")]).toEqual(["fr", "Langue"]);
  await loadWords("en");
  expect([currentLanguage(), t("Language")]).toEqual(["en", "Language"]);
});
