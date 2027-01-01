// The language choice (owner, 1 Jan 2027: "strictly the default will be English then they can change"; docs/plans/arabic.md,
// part 2): English unless this device chose another.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { LANGUAGES, LANGUAGE_SCRIPT, WAIT_ATTRIBUTE, directionOf, getStoredLanguage, setStoredLanguage } from "./language";

const page = () => document.documentElement;
const runScript = () => { new Function(LANGUAGE_SCRIPT)(); };
beforeEach(() => { localStorage.clear(); page().lang = "en"; page().dir = ""; page().removeAttribute(WAIT_ATTRIBUTE); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear(); });

describe("the language of a device", () => {
  it("is English at first, whatever the phone's language", () => {
    vi.spyOn(window.navigator, "language", "get").mockReturnValue("ar-LB");
    expect(getStoredLanguage()).toBe("en");
  });
  it("is the one chosen", () => {
    for (const { key } of LANGUAGES) { expect(setStoredLanguage(key)).toBe(true); expect(getStoredLanguage()).toBe(key); }
  });
  it("is English when what's kept isn't a language", () => {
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
  it("another language: the page has its lang and waits out of sight, never for good", () => {
    vi.useFakeTimers();
    setStoredLanguage("ar");
    runScript();
    expect([page().lang, page().hasAttribute(WAIT_ATTRIBUTE)]).toEqual(["ar", true]);
    vi.advanceTimersByTime(8000);
    expect(page().hasAttribute(WAIT_ATTRIBUTE)).toBe(false);
  });
  it("agrees with the app on every kept value", () => {
    for (const kept of ["en", "fr", "ar", "de", null]) {
      localStorage.clear(); page().lang = "en"; page().dir = "";
      if (kept !== null) localStorage.setItem("essa_language", kept);
      runScript();
      expect(page().lang).toBe(getStoredLanguage());
      expect(page().dir || "ltr").toBe(directionOf(getStoredLanguage()));
    }
  });
});
