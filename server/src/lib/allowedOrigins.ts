/**
 * App plan item 1 (owner, 2026-12-12): the origins whose pages may call this API from a browser.
 *
 * CLIENT_ORIGIN is the website (default http://localhost:3000, as before). APP_ORIGINS, comma-separated, adds the
 * phone app's own origins: its pages are files inside the app, served from https://localhost on Android and
 * capacitor://localhost on iPhone, and they call this server directly (the website goes through its own /api
 * route). Unset, nothing is added and the server behaves exactly as before.
 *
 * Only a bare https:// or capacitor:// origin counts. A wildcard, plain http, a path, or "null" is dropped, so a
 * typo can't let every site call the server. Duplicates appear once.
 */
const BARE_ORIGIN = /^(https|capacitor):\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;

export function allowedOrigins(): string[] {
  const website = process.env.CLIENT_ORIGIN ?? "http://localhost:3000";
  const app = (process.env.APP_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => BARE_ORIGIN.test(s));
  return [...new Set([website, ...app])];
}
