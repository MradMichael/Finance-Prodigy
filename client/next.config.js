const { securityHeaders, isBareHttpsOrigin } = require("./securityHeaders");

// App plan item 1 (owner, 2026-12-12): NEXT_PUBLIC_ESSA_TARGET=app builds the client as plain files for the phone
// app (`npm run build:app`). Those pages call ESSA's server directly (lib/appTarget.ts), so the build refuses to
// start without its address. The website build (no target) is unchanged.
const APP_BUILD = process.env.NEXT_PUBLIC_ESSA_TARGET === "app";
if (APP_BUILD && !isBareHttpsOrigin(process.env.NEXT_PUBLIC_ESSA_API_BASE)) {
  throw new Error("The app build needs NEXT_PUBLIC_ESSA_API_BASE set to the server's bare https origin, e.g. https://your-api.onrender.com");
}

// TODO 154 (owner, 2026-12-07): the build, baked into the page and sent with every push (lib/clientBuild.ts). The
// commit is Vercel's (VERCEL_GIT_COMMIT_SHA, as the service worker's version line takes it), 7 hex, or "" locally.
const ESSA_COMMIT = /^[0-9a-f]{7,40}$/i.test(process.env.VERCEL_GIT_COMMIT_SHA ?? "") ? process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 7).toLowerCase() : "";

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: { NEXT_PUBLIC_ESSA_COMMIT: ESSA_COMMIT, NEXT_PUBLIC_ESSA_BUILT_AT: new Date().toISOString() },
  // SEC-04 / R1 (session 55): /api is answered by the site's own proxy route (app/api/[...path]/route.ts). This
  // rewrite is its fallback: Next applies a plain list of rewrites BEFORE dynamic routes (the route would never
  // run), and a fallback only when no route answered. Deleting the route file brings the rewrite back.
  async rewrites() {
    return {
      fallback: [
        {
          source: "/api/:path*",
          // `||`, not `??` (session 37): an empty API_URL counts as unset, so /api is never rewritten onto itself.
          destination: `${process.env.API_URL || "http://localhost:4000"}/api/:path*`,
        },
      ],
    };
  },
  // FB-1c (SEC-03, PRIV-01). Production only: `next dev` needs eval for hot
  // reload, which the policy forbids. What each header does, and the way back
  // to report-only (ESSA_CSP_REPORT_ONLY=1 at build), is in securityHeaders.js.
  async headers() {
    if (process.env.NODE_ENV !== "production") return [];
    return [
      { source: "/:path*", headers: securityHeaders({ enforce: process.env.ESSA_CSP_REPORT_ONLY !== "1" }) },
      // The self-hosted fonts' file names carry their version, so a year as immutable is safe.
      { source: "/fonts/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      // Session 34 (decision 26): the worker is generated per build; the browser re-checks it rather than keeping a copy.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
};

// App plan item 1: what the app build changes. A static export can't serve a route, a rewrite or a response
// header, so the /api proxy route is left out (it's the app folder's only .ts route file; every page and layout
// is .tsx, next-config.app.test.ts checks that), and so are the rewrite and the headers: the app calls the server
// directly and carries its content policy in the page (lib/appShell.ts). trailingSlash writes each page as
// <page>/index.html, which the app's own file server finds on a cold open of any page.
const appConfig = APP_BUILD
  ? (({ rewrites: _r, headers: _h, ...rest }) => ({
      ...rest,
      output: "export",
      trailingSlash: true,
      pageExtensions: ["tsx", "jsx"],
      images: { unoptimized: true },
    }))(nextConfig)
  : nextConfig;

module.exports = appConfig;
