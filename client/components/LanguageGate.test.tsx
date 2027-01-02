// The built page is English. A device set to another language must never see it turn into the other one, run a screen twice,
// or report a page that doesn't match (docs/plans/arabic.md, part 2). The pages are built by the server's renderer and taken
// over by the browser's, as they are live.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, useEffect } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { render } from "@testing-library/react";
import LanguageGate from "./LanguageGate";
import { speak, t } from "../lib/words";
import { WAIT_ATTRIBUTE, type Language } from "../lib/language";

const net = vi.hoisted(() => ({ down: false }));
vi.mock("../lib/words", async (original) => {
  const words = await original<typeof import("../lib/words")>();
  return { ...words, loadWords: (l: Language) => (net.down ? Promise.reject(new Error("offline")) : words.loadWords(l)) };
});

const rendered: string[] = [];
let opened = 0;
function Screen() {
  const text = t("Language");
  rendered.push(text);
  useEffect(() => { opened++; }, []);
  return <h1>{text}</h1>;
}
const tree = <LanguageGate><Screen /></LanguageGate>;

let root: Root | null = null;
const complaints = vi.fn();
/** The page as built, then taken over on a device with this choice. */
async function open(language: string | null) {
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = renderToString(tree);
  expect(host.textContent).toBe("Language");
  const built = host.querySelector("h1");
  rendered.length = 0;
  if (language !== null) { localStorage.setItem("essa_languages_preview", "on"); localStorage.setItem("essa_language", language); document.documentElement.setAttribute(WAIT_ATTRIBUTE, ""); }
  await act(async () => { root = hydrateRoot(host, tree, { onRecoverableError: complaints }); });
  await until(() => !document.documentElement.hasAttribute(WAIT_ATTRIBUTE));
  return { host, built };
}
/** The words come as a file, which takes as long as it takes. */
async function until(done: () => boolean) {
  for (let i = 0; i < 400 && !done(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  expect(done()).toBe(true);
}

beforeEach(() => { localStorage.clear(); rendered.length = 0; opened = 0; complaints.mockClear(); net.down = false; speak("en", {}); });
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null; document.body.innerHTML = ""; document.documentElement.lang = "en"; document.documentElement.dir = ""; localStorage.clear(); speak("en", {});
});

describe("a built page, opened", () => {
  it("in English: the page that was built stays, and runs once", async () => {
    const { host, built } = await open(null);
    expect(host.querySelector("h1")).toBe(built);
    expect([host.textContent, opened, document.documentElement.lang]).toEqual(["Language", 1, "en"]);
    expect(complaints).not.toHaveBeenCalled();
  });
  it.each([["fr", "Langue"], ["ar", "اللغة"]])("in %s: one page in its words, run once, with no English on the way", async (language, word) => {
    const { host } = await open(language);
    expect(host.textContent).toBe(word);
    expect(new Set(rendered)).toEqual(new Set([word]));
    expect([opened, document.documentElement.lang, document.documentElement.dir]).toEqual([1, language, language === "ar" ? "rtl" : "ltr"]);
    expect(complaints).not.toHaveBeenCalled();
  });
});

it("words that don't arrive leave the page in English, not blank", async () => {
  net.down = true;
  const { host } = await open("ar");
  expect([host.textContent, opened, document.documentElement.lang]).toEqual(["Language", 1, "en"]);
});

it("the phone app, whose pages wait for its own storage, opens in the words too", async () => {
  localStorage.setItem("essa_languages_preview", "on");
  localStorage.setItem("essa_language", "fr");
  await act(async () => { render(tree); });
  await until(() => document.body.textContent === "Langue");
  expect([opened, new Set(rendered)]).toEqual([1, new Set(["Langue"])]);
});

it("in another language, asks for the owner's newer lines once the screens are there; in English, never", async () => {
  const fetched = vi.fn(async () => ({ ok: true, json: async () => ({ lines: { Language: "La langue" } }) }));
  vi.stubGlobal("fetch", fetched);
  try {
    await open(null);
    expect(fetched).not.toHaveBeenCalled();
    await act(async () => root?.unmount());
    const { host } = await open("fr");
    await until(() => localStorage.getItem("essa_published_words_fr") !== null);
    expect((fetched.mock.calls as unknown as [string][]).map(([url]) => url)).toEqual(["/api/words/fr"]);
    expect(host.textContent).toBe("Langue");
  } finally { vi.unstubAllGlobals(); }
});
