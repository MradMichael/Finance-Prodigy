// App plan item 1 (owner, 2026-12-12): `NEXT_PUBLIC_ESSA_TARGET=app` builds the client as plain files for the
// phone app (Next's static export). The website build is unchanged; the app build drops what only a server can
// do: the /api proxy route and rewrite (it calls ESSA's server directly, lib/appTarget.ts) and the response
// headers (the content policy goes in the page instead, lib/appShell.ts).
import { describe, it, expect, afterEach } from "vitest";
import { createRequire } from "node:module";
import { join } from "node:path";

const req = createRequire(join(process.cwd(), "next.config.js"));
const KEYS = ["NEXT_PUBLIC_ESSA_TARGET", "NEXT_PUBLIC_ESSA_API_BASE"] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

function load(env: Partial<Record<(typeof KEYS)[number], string>>) {
  for (const k of KEYS) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  for (const m of ["./next.config.js", "./securityHeaders.js"]) delete req.cache[req.resolve(m)];
  return req("./next.config.js");
}
afterEach(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

describe("next.config.js, website build", () => {
  it("is a normal server build with the /api fallback and the security headers", () => {
    const cfg = load({});
    expect(cfg.output).toBeUndefined();
    expect(typeof cfg.rewrites).toBe("function");
    expect(typeof cfg.headers).toBe("function");
    expect(cfg.pageExtensions).toBeUndefined();
  });
});

describe("next.config.js, app build", () => {
  const env = { NEXT_PUBLIC_ESSA_TARGET: "app", NEXT_PUBLIC_ESSA_API_BASE: "https://api.example.test" };

  it("exports plain files, one folder per page, with no image server", () => {
    const cfg = load(env);
    expect(cfg.output).toBe("export");
    expect(cfg.trailingSlash).toBe(true);
    expect(cfg.images).toMatchObject({ unoptimized: true });
  });

  it("leaves out the /api proxy route (a .ts route file) and has no rewrites or headers, which an export can't serve", () => {
    const cfg = load(env);
    expect(cfg.pageExtensions).toEqual(["tsx", "jsx"]);
    expect(cfg.rewrites).toBeUndefined();
    expect(cfg.headers).toBeUndefined();
  });

  it("refuses to build without a bare https server address", () => {
    for (const base of [undefined, "", "http://api.example.test", "https://api.example.test/path"]) {
      expect(() => load({ NEXT_PUBLIC_ESSA_TARGET: "app", NEXT_PUBLIC_ESSA_API_BASE: base }), String(base)).toThrow(/NEXT_PUBLIC_ESSA_API_BASE/);
    }
  });

  it("the only route file the export leaves out is the /api proxy", async () => {
    const { readdirSync, statSync } = await import("node:fs");
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/^(page|layout|route|loading|error|not-found|template|default|global-error)\.(ts|js)$/.test(name)) found.push(p);
      }
    };
    walk(join(process.cwd(), "app"));
    expect(found.map((p) => p.slice(process.cwd().length + 1))).toEqual([join("app", "api", "[...path]", "route.ts")]);
  });
});
