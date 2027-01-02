// The language choice (owner, 1 Jan 2027: "strictly the default will be English then they can change"; docs/plans/arabic.md,
// part 2): English unless this device chose another, and no choice shown until French and Arabic are both complete.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { LANGUAGES, LANGUAGE_SCRIPT, WAIT_ATTRIBUTE, directionOf, getStoredLanguage, languagesShown, setStoredLanguage } from "./language";

const page = () => document.documentElement;
const runScript = (search = "") => { window.history.replaceState(null, "", `/${search}`); new Function(LANGUAGE_SCRIPT)(); };
beforeEach(() => { localStorage.clear(); page().lang = "en"; page().dir = ""; page().removeAttribute(WAIT_ATTRIBUTE); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); window.history.replaceState(null, "", "/"); localStorage.clear(); });

describe("the language of a device", () => {
  it("is English at first, whatever the phone's language", () => {
    vi.spyOn(window.navigator, "language", "get").mockReturnValue("ar-LB");
    expect(getStoredLanguage()).toBe("en");
    localStorage.setItem("essa_languages_preview", "on");
    expect(getStoredLanguage()).toBe("en");
  });
  it("is the one chosen, on a device that shows the choice", () => {
    localStorage.setItem("essa_languages_preview", "on");
    for (const { key } of LANGUAGES) { expect(setStoredLanguage(key)).toBe(true); expect(getStoredLanguage()).toBe(key); }
  });
  it("is English for anyone who can't see the choice, so nobody is left in a language they can't change", () => {
    setStoredLanguage("ar");
    expect(languagesShown()).toBe(false);
    expect(getStoredLanguage()).toBe("en");
  });
  it("is English when what's kept isn't a language", () => {
    localStorage.setItem("essa_languages_preview", "on");
    localStorage.setItem("essa_language", "de");
    expect(getStoredLanguage()).toBe("en");
  });
  it("is English, and says so, when the device keeps nothing", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(setStoredLanguage("fr")).toBe(false);
    expect(getStoredLanguage()).toBe("en");
  });
});

describe("the script in the page's head", () => {
  it("leaves an English page as it is", () => {
    runScript();
    expect([page().lang, page().hasAttribute(WAIT_ATTRIBUTE)]).toEqual(["en", false]);
  });
  it("?languages=on shows the choice on this device from then on, and ?languages=off hides it", () => {
    runScript("?languages=on");
    expect(languagesShown()).toBe(true);
    runScript();
    expect(languagesShown()).toBe(true);
    setStoredLanguage("fr");
    runScript("?a=1&languages=off");
    expect([languagesShown(), getStoredLanguage(), page().lang]).toEqual([false, "en", "en"]);
  });
  it("another language: the page has its lang and waits out of sight, never for good", () => {
    vi.useFakeTimers();
    localStorage.setItem("essa_languages_preview", "on");
    setStoredLanguage("ar");
    runScript();
    expect([page().lang, page().hasAttribute(WAIT_ATTRIBUTE)]).toEqual(["ar", true]);
    vi.advanceTimersByTime(8000);
    expect(page().hasAttribute(WAIT_ATTRIBUTE)).toBe(false);
  });
  it("agrees with the app on every kept value", () => {
    for (const preview of ["on", "off", null]) for (const kept of ["en", "fr", "ar", "de", null]) {
      localStorage.clear(); page().lang = "en"; page().dir = "";
      if (preview !== null) localStorage.setItem("essa_languages_preview", preview);
      if (kept !== null) localStorage.setItem("essa_language", kept);
      runScript();
      expect(page().lang).toBe(getStoredLanguage());
      expect(page().dir || "ltr").toBe(directionOf(getStoredLanguage()));
    }
  });
});
