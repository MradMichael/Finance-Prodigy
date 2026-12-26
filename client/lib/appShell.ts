// App plan item 1 (owner, 2026-12-12): what the root layout puts in <head> for each build.
//
// Website: the content policy arrives as a response header (securityHeaders.js, through next.config.js), and the
// service worker registers so the site opens offline. App (NEXT_PUBLIC_ESSA_TARGET=app): a bundled page has no
// server to send that header, so the same policy goes in a <meta> tag, allowing calls to ESSA's server only; and
// no service worker, because the app's files are already on the phone and a new version comes through the store.
import { appApiBase, isAppBuild } from "./appTarget";
import { RELEASES_ORIGIN, testBuildNumber } from "./testApp";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { appPolicy } = require("../securityHeaders") as { appPolicy: (origin: string, alsoCalls?: string[]) => string };

export interface AppHead {
  /** The content policy for a <meta http-equiv> tag, or null when the response header carries it. */
  csp: string | null;
  registerServiceWorker: boolean;
}

export function appHead(): AppHead {
  if (!isAppBuild()) return { csp: null, registerServiceWorker: true };
  const base = appApiBase();
  if (base === null) throw new Error("The app build needs NEXT_PUBLIC_ESSA_API_BASE set to the server's bare https origin");
  return { csp: appPolicy(base, testBuildNumber() === null ? [] : [RELEASES_ORIGIN]), registerServiceWorker: false };
}
