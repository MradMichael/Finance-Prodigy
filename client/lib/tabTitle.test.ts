// The tab's title follows the language (docs/plans/arabic.md, part 8): every page's own, on opening and on going to another.
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";
import { followTabTitle, tabTitle } from "./tabTitle";
import { speak } from "./words";
import { AR } from "./words/ar";
import { FR } from "./words/fr";

afterEach(() => { speak("en", {}); document.title = ""; });

const titles = ["", ...readdirSync("app", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `${d.name}/`)].flatMap((folder) => {
  let layout = ""; try { layout = readFileSync(`app/${folder}layout.tsx`, "utf8"); } catch { return []; }
  const title = /title: "([^"]+)"/.exec(layout)?.[1];
  return title ? [title] : [];
});

it("every page's title is in both languages, but the admin's", () => {
  expect(titles.length).toBeGreaterThan(9);
  for (const [language, words] of [["fr", FR], ["ar", AR]] as const) {
    speak(language, words);
    expect(titles.filter((title) => tabTitle(title) === title)).toEqual(["Admin panel · ESSA"]);
  }
});

it("in English nothing changes", () => {
  for (const title of titles) expect(tabTitle(title)).toBe(title);
});

it("changes the title that's there and the ones set after, until it's stopped", async () => {
  speak("fr", FR);
  document.title = "Profile · ESSA";
  const stop = followTabTitle();
  expect(document.title).toBe("Profil · ESSA");
  document.title = "About · ESSA";
  await new Promise((r) => setTimeout(r, 20));
  expect(document.title).toBe("À propos · ESSA");
  stop();
  document.title = "Sign in · ESSA";
  await new Promise((r) => setTimeout(r, 20));
  expect(document.title).toBe("Sign in · ESSA");
});
