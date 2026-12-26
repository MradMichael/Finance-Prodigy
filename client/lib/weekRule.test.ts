// Who WebKit's 7-day rule covers (docs/plans/safari-seven-days.md): a browser on Apple's WebKit, not a site opened from the
// Home Screen, and never another engine. webkit.org/tracking-prevention: "all other script-writeable storage" is deleted
// "after 7 days of no user interaction with the website"; "The first-party domain of home screen web applications is exempt".
import { describe, it, expect, afterEach, vi } from "vitest";
import { weekRuleBrowser } from "./weekRule";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
const as = (userAgent: string, o: { standalone?: boolean; displayMode?: boolean } = {}) => {
  vi.stubGlobal("navigator", { userAgent, standalone: o.standalone });
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: !!o.displayMode && q === "(display-mode: standalone)" }));
};
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("covered", () => {
  it.each([
    ["Safari on an iPhone", `${IPHONE} Version/18.1 Mobile/15E148 Safari/604.1`, "Safari"],
    ["Safari on an iPad, which calls itself a Mac", `${MAC} AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15`, "Safari"],
    ["Chrome on an iPhone", `${IPHONE} CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1`, "This browser"],
    ["Firefox on an iPhone", `${IPHONE} FxiOS/133.0 Mobile/15E148 Safari/605.1.15`, "This browser"],
    ["Edge on an iPhone, which also says Version", `${IPHONE} Version/18.0 EdgiOS/131.0.2903.68 Mobile/15E148 Safari/604.1`, "This browser"],
    ["a page opened inside another iPhone app", `${IPHONE} Mobile/15E148`, "This browser"],
  ])("%s", (_name, ua, called) => {
    as(ua);
    expect(weekRuleBrowser()).toBe(called);
  });
});

describe("not covered: no false warning", () => {
  it.each([
    ["Chrome on Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"],
    ["Chrome on Android", "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"],
    ["Samsung Internet", "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36"],
    ["Chrome on a Mac", `${MAC} AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36`],
    ["Edge on a Mac", `${MAC} AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0`],
    ["Firefox on a Mac", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0"],
  ])("%s", (_name, ua) => {
    as(ua);
    expect(weekRuleBrowser()).toBeNull();
  });

  it("ESSA opened from the Home Screen, by either sign of it", () => {
    as(`${IPHONE} Mobile/15E148`, { standalone: true });
    expect(weekRuleBrowser()).toBeNull();
    as(`${IPHONE} Mobile/15E148`, { displayMode: true });
    expect(weekRuleBrowser()).toBeNull();
  });

  it("the phone app's own build", () => {
    vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "app");
    as(`${IPHONE} Mobile/15E148`);
    expect(weekRuleBrowser()).toBeNull();
  });
});
