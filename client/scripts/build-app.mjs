// App plan item 1 (owner, 2026-12-12): `npm run build:app` builds the client as plain files for the phone app,
// into client/out. It needs the server's address, NEXT_PUBLIC_ESSA_API_BASE (a bare https origin), in the
// environment; next.config.js refuses to build without it. No service worker is built: the app's files are on
// the phone already. Written as a script, not an inline `VAR=x next build`, so it runs the same on Windows.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const next = require.resolve("next/dist/bin/next");
const env = { ...process.env, NEXT_PUBLIC_ESSA_TARGET: "app" };
const run = spawnSync(process.execPath, [next, "build"], { stdio: "inherit", env });
process.exit(run.status ?? 1);
