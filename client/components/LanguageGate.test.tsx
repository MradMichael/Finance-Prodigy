// The built page is English. A device set to another language must never see it turn into the other one, run a screen twice,
// or report a page that doesn't match (docs/plans/arabic.md, part 2). The pages are built by the server's renderer and taken
// over by the browser's, as they are live.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, useEffect } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { render, screen } from "@testing-library/react";
import LanguageGate from "./LanguageGate";
import { speak, t } from "../lib/words";
import { WAIT_ATTRIBUTE } from "../lib/language";

const broken = vi.hoisted(() => ({ ar: false }));
vi.mock("../lib/words/ar", async (original) => { if (broken.ar) throw new Error("offline"); return original(); });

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
  await act(async () => { await vi.waitFor(() => expect(document.documentElement.hasAttribute(WAIT_ATTRIBUTE)).toBe(false)); });
  return { host, built };
}

beforeEach(() => { localStorage.clear(); rendered.length = 0; opened = 0; complaints.mockClear(); broken.ar = false; speak("en", {}); });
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
  broken.ar = true;
  vi.resetModules();
  const { host } = await open("ar");
  expect([host.textContent, opened, document.documentElement.lang]).toEqual(["Language", 1, "en"]);
});

it("the phone app, whose pages wait for its own storage, opens in the words too", async () => {
  localStorage.setItem("essa_languages_preview", "on");
  localStorage.setItem("essa_language", "fr");
  render(tree);
  expect(await screen.findByText("Langue")).toBeInTheDocument();
  expect([opened, new Set(rendered)]).toEqual([1, new Set(["Langue"])]);
});
