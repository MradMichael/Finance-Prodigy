// App plan item 1 (owner, 2026-12-12, "Start building"): where the client sends its calls to ESSA's server.
//
// The website calls relative /api paths, and the site's own route (app/api/[...path]/route.ts) forwards them to
// the server. The phone app is the same client built as plain files (NEXT_PUBLIC_ESSA_TARGET=app, `npm run
// build:app`); a page inside the app has no /api of its own, so in that build each call goes straight to the
// server named by NEXT_PUBLIC_ESSA_API_BASE. next.config.js refuses an app build without a valid address; this
// refuses too, so a misbuilt app fails loudly rather than calling somewhere unexpected.
//
// Both variables are read at call time: Next writes NEXT_PUBLIC_ values into the built files, and tests set them.

/** True in the phone app's build. */
export function isAppBuild(): boolean {
  return process.env.NEXT_PUBLIC_ESSA_TARGET === "app";
}

/** The app build's server address, without a trailing slash, or null if it isn't a bare https origin. */
export function appApiBase(): string | null {
  const raw = process.env.NEXT_PUBLIC_ESSA_API_BASE;
  if (typeof raw !== "string" || !/^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?\/?$/.test(raw)) return null;
  try {
    const origin = new URL(raw).origin;
    return origin === raw.replace(/\/$/, "") ? origin : null;
  } catch {
    return null;
  }
}

/** The address to call for `path` (which must start with /api/): itself on the website, the server's in the app. */
export function apiUrl(path: string): string {
  if (!path.startsWith("/api/")) throw new Error(`apiUrl takes a path under /api/, got ${JSON.stringify(path)}`);
  if (!isAppBuild()) return path;
  const base = appApiBase();
  if (base === null) throw new Error("The app build needs NEXT_PUBLIC_ESSA_API_BASE set to the server's bare https origin");
  return `${base}${path}`;
}
