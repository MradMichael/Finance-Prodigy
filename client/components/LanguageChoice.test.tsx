// The language in Profile, beside the theme (owner, 1 Jan 2027: "choices in the setting like the theme"): out of sight for
// now; once shown, three names each in its own words, the one in use marked, and a choice that's kept and reloads ESSA.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LanguageChoice from "./LanguageChoice";
import { ThemeProvider } from "../contexts/ThemeContext";
import { getStoredLanguage } from "../lib/language";
import { loadWords, speak } from "../lib/words";

beforeEach(() => localStorage.clear());
afterEach(() => { localStorage.clear(); speak("en", {}); });
const open = (reload = vi.fn()) => { render(<ThemeProvider><LanguageChoice reload={reload} /></ThemeProvider>); return reload; };
const names = () => screen.getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")]);

it("isn't shown until both languages are complete", () => {
  open();
  expect(screen.queryByRole("heading")).toBeNull();
  expect(screen.queryAllByRole("button")).toEqual([]);
});

it("on a device that asked for it: three names, English in use", () => {
  localStorage.setItem("essa_languages_preview", "on");
  open();
  expect(screen.getByRole("group", { name: "Language" })).toBeInTheDocument();
  expect(names()).toEqual([["English", "true"], ["Français", "false"], ["العربية", "false"]]);
});

it("a choice is kept and ESSA reloads; the one in use does nothing", async () => {
  localStorage.setItem("essa_languages_preview", "on");
  const reload = open();
  await userEvent.click(screen.getByRole("button", { name: "English" }));
  expect(reload).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "العربية" }));
  expect([getStoredLanguage(), reload.mock.calls.length]).toEqual(["ar", 1]);
});

it("a device that won't keep it doesn't reload for nothing", async () => {
  localStorage.setItem("essa_languages_preview", "on");
  const reload = open();
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
  await userEvent.click(screen.getByRole("button", { name: "Français" }));
  full.mockRestore();
  expect(reload).not.toHaveBeenCalled();
});

it("in Arabic it's in Arabic, and the way back to English reads English", async () => {
  localStorage.setItem("essa_languages_preview", "on");
  await loadWords("ar");
  open();
  expect(screen.getByRole("heading", { name: "اللغة" })).toBeInTheDocument();
  expect(names()).toEqual([["English", "false"], ["Français", "false"], ["العربية", "true"]]);
});
