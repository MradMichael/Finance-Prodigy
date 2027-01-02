import { isAppBuild } from "./appTarget";
import { t } from "./words";

/**
 * WebKit's 7-day rule (docs/plans/safari-seven-days.md): a browser built on Apple's WebKit deletes everything a website
 * saved after 7 days of use of the browser with no tap, click or key on the site. ESSA's data is what it deletes. A site
 * added to the Home Screen is exempt (webkit.org/tracking-prevention).
 */
export const WEEK_RULE_DAYS = 7;

/** Another engine's name in the browser's own description of itself: Chrome, Edge, Opera and Firefox on a Mac. */
const OTHER_ENGINE = /\b(?:Chrome|Chromium|HeadlessChrome|Edg|OPR|Firefox)\//;
/** On an iPhone or iPad these run on WebKit too, under their own names: Chrome, Firefox, Edge, Opera, DuckDuckGo, Google. */
const NOT_SAFARI = /\b(?:CriOS|FxiOS|EdgiOS|OPiOS|OPT|DuckDuckGo|Ddg|GSA)\//;

/** What to call this browser when the rule covers ESSA in it: "Safari", or "This browser" for the others. Null: not covered. */
export function weekRuleBrowser(): "Safari" | "This browser" | null {
  if (isAppBuild() || typeof navigator === "undefined" || typeof window === "undefined") return null;
  const ua = navigator.userAgent;
  if (!/\b(?:iPhone|iPad|iPod|Macintosh)\b/.test(ua) || !/\bAppleWebKit\//.test(ua) || OTHER_ENGINE.test(ua)) return null;
  if (installed()) return null;
  return /\bVersion\//.test(ua) && !NOT_SAFARI.test(ua) ? "Safari" : "This browser";
}

/** Opened from the Home Screen or the Dock, not in a browser tab. */
function installed(): boolean {
  if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  try { return typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches; } catch { return false; }
}

const named = (browser: string) => (browser === "This browser" ? t("This browser") : browser);

/** Every sentence here is a draft for the owner's word. */
export const WEEK_RULE = {
  home: (browser: string) => t("{browser} can delete your ESSA data if you don't use ESSA for 7 days. Backup is off, so this is the only copy. Download one now, or turn on backup in Profile.", { browser: named(browser) }),
  storage: (browser: string) => t("{browser} can also delete it if you don't use ESSA for 7 days. ESSA opened from your Home Screen doesn't have that limit, but it starts empty there, so turn on backup before you sign in to it.", { browser: named(browser) }),
  get profile() { return t("Open Profile"); },
};
