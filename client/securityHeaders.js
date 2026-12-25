/**
 * The security headers every production page carries (FB-1c, SEC-03).
 *
 * PHASE 2 (now): the full content policy is ENFORCED in production. What it
 * blocks is still reported to our own server (/api/csp-report, logged as page
 * path plus blocked origin or keyword). Phase 1 ran it REPORT-ONLY from the
 * first deploy; the owner's gate for this switch (2026-10-06): after 7 days
 * AND once the report tab, a statement import and a service-worker load have
 * each run in real use. The way back without a code change:
 * ESSA_CSP_REPORT_ONLY=1 at build time restores phase 1.
 *
 * ENFORCED EITHER WAY: frame-ancestors, base-uri and object-src, which
 * nothing legitimate here uses, plus X-Frame-Options (older browsers),
 * nosniff, and no-referrer.
 *
 * 'unsafe-inline' IN script-src IS DELIBERATE, AND ITS LIMIT IS REAL. Next.js
 * puts 5 inline scripts on every page, with content that changes per page and
 * per build. Hashes can't follow that, and nonces would make every page render
 * on a server instead of being served static. So an injected inline script
 * RUNS. What the policy still does: no script from another site, no eval, and
 * no sending data elsewhere by fetch, beacon, image, font, frame or form.
 * Every request this app makes is same-origin; the API comes through the
 * /api rewrite. No content policy can stop a script that navigates the tab
 * away with data in the URL. Escaping (FB-1a) stays the first defence. Nonces
 * are a recorded later item.
 *
 * style-src needs 'unsafe-inline' whatever script-src does: the
 * server-rendered pages carry style="..." attributes, from React's inline
 * styles.
 */
const REPORT_PATH = "/api/csp-report";

/** The part enforced from day one. */
const ALWAYS_ENFORCED = "frame-ancestors 'none'; base-uri 'none'; object-src 'none'";

const POLICY = [
  ["default-src", "'self'"],
  ["script-src", "'self' 'unsafe-inline'"],
  ["style-src", "'self' 'unsafe-inline'"],
  ["img-src", "'self'"],
  ["font-src", "'self'"],
  ["connect-src", "'self'"],
  ["worker-src", "'self'"], // the service worker, and pdf.js's statement-reading worker
  ["manifest-src", "'self'"],
  ["frame-src", "'none'"],
  ["form-action", "'self'"],
  ["frame-ancestors", "'none'"],
  ["base-uri", "'none'"],
  ["object-src", "'none'"],
  ["report-uri", REPORT_PATH], // read by browsers without the Reporting API, Firefox among them
  ["report-to", "csp"],
].map(([directive, sources]) => `${directive} ${sources}`).join("; ");

/**
 * App plan item 1 (owner, 2026-12-12): true for a bare https origin ("https://host" or "https://host:port"), with
 * no path, query, user name or anything else. The app build's server address must be one, because it goes into
 * the content policy and every request the app makes.
 * @param {unknown} s
 */
function isBareHttpsOrigin(s) {
  if (typeof s !== "string" || !/^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?\/?$/.test(s)) return false;
  try { return new URL(s).origin === s.replace(/\/$/, ""); } catch { return false; }
}

/** Directives a <meta> policy can't carry (browsers ignore them there), so the app's policy leaves them out. */
const NOT_IN_META = ["frame-ancestors", "report-uri", "report-to"];

/**
 * App plan item 1: the policy for the phone app, whose pages are files inside the app with no server to send a
 * header, so it goes in a <meta> tag (lib/appShell.ts). The same as POLICY, except that it may also call ESSA's
 * server (the app has no same-origin /api) and leaves out what a meta tag can't carry.
 * @param {string} apiOrigin
 * @param {string[]} [alsoCalls] other bare https origins this build may call (ESSA Test asks GitHub for its newest file)
 */
function appPolicy(apiOrigin, alsoCalls = []) {
  const origins = [apiOrigin, ...alsoCalls].map((o) => {
    if (!isBareHttpsOrigin(o)) throw new Error(`appPolicy needs a bare https origin, got ${JSON.stringify(o)}`);
    return o.replace(/\/$/, "");
  });
  return POLICY.split("; ")
    .filter((d) => !NOT_IN_META.includes(d.split(" ")[0]))
    .map((d) => (d.startsWith("connect-src ") ? `connect-src 'self' ${origins.join(" ")}` : d))
    .join("; ");
}

/** @param {{ enforce: boolean }} opts */
function securityHeaders({ enforce }) {
  return [
    ...(enforce
      ? [{ key: "Content-Security-Policy", value: POLICY }]
      : [
          { key: "Content-Security-Policy", value: ALWAYS_ENFORCED },
          { key: "Content-Security-Policy-Report-Only", value: POLICY },
        ]),
    { key: "Reporting-Endpoints", value: `csp="${REPORT_PATH}"` },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "no-referrer" },
  ];
}

module.exports = { securityHeaders, REPORT_PATH, POLICY, appPolicy, isBareHttpsOrigin };
