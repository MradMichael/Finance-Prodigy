/**
 * TODO 154 (owner, 2026-12-07): the build this page came from, sent with every push so the server can refuse an app
 * older than its minimum (MIN_CLIENT_BUILT_AT) and log which build it refused. next.config.js bakes both values into
 * the page when it's built; a page served from an old cache carries its old build, which is the point.
 *
 * The two reads are written out in full: Next replaces exactly `process.env.NEXT_PUBLIC_…` in the page's code.
 * No build time (a page built without next.config's values): no build is sent, and a server with a build floor
 * refuses the push, as it would an app from before this.
 */
export interface ClientBuild { commit: string | null; builtAt: string }

export function clientBuild(): ClientBuild | null {
  const builtAt = process.env.NEXT_PUBLIC_ESSA_BUILT_AT;
  if (!builtAt) return null;
  const commit = process.env.NEXT_PUBLIC_ESSA_COMMIT;
  return { commit: commit && /^[0-9a-f]{7}$/.test(commit) ? commit : null, builtAt };
}
