// App plan item 1 (owner, 2026-12-12, "Start building"): the phone app is the same client, built as plain files
// and bundled inside the app. A bundled page has no /api of its own (the site's /api route runs only on Vercel),
// so in the app build every call goes straight to ESSA's server, named at build time by NEXT_PUBLIC_ESSA_API_BASE.
// The website build is unchanged: relative /api, through the site's own route.
import { describe, it, expect, afterEach } from "vitest";
import { apiUrl, isAppBuild, appApiBase } from "./appTarget";

const saved = { target: process.env.NEXT_PUBLIC_ESSA_TARGET, base: process.env.NEXT_PUBLIC_ESSA_API_BASE };
function setEnv(target: string | undefined, base: string | undefined) {
  if (target === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = target;
  if (base === undefined) delete process.env.NEXT_PUBLIC_ESSA_API_BASE; else process.env.NEXT_PUBLIC_ESSA_API_BASE = base;
}
afterEach(() => setEnv(saved.target, saved.base));

describe("where the client sends /api calls", () => {
  it("the website build keeps relative /api paths, even if a base is set", () => {
    setEnv(undefined, "https://api.example.test");
    expect(isAppBuild()).toBe(false);
    expect(apiUrl("/api/sync/pull")).toBe("/api/sync/pull");
  });

  it("the app build sends them to the server named at build time", () => {
    setEnv("app", "https://api.example.test");
    expect(isAppBuild()).toBe(true);
    expect(apiUrl("/api/sync/pull")).toBe("https://api.example.test/api/sync/pull");
  });

  it("a trailing slash on the base doesn't double the slash", () => {
    setEnv("app", "https://api.example.test/");
    expect(apiUrl("/api/events")).toBe("https://api.example.test/api/events");
  });

  it("the app build refuses a base that isn't a bare https origin, rather than calling somewhere unexpected", () => {
    for (const bad of [undefined, "", "http://api.example.test", "https://api.example.test/api", "api.example.test", "https://user:pw@api.example.test"]) {
      setEnv("app", bad);
      expect(appApiBase(), String(bad)).toBeNull();
      expect(() => apiUrl("/api/sync/pull"), String(bad)).toThrow(/NEXT_PUBLIC_ESSA_API_BASE/);
    }
  });

  it("only paths under /api are rewritten", () => {
    setEnv("app", "https://api.example.test");
    expect(() => apiUrl("/sync/pull")).toThrow();
    expect(() => apiUrl("https://elsewhere.test/api/x")).toThrow();
  });
});

describe("every call to the server goes through apiUrl", () => {
  it("no client file outside the site's own proxy fetches a literal /api path", async () => {
    const { readFileSync, readdirSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = join(__dirname, "..");
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (name === "node_modules" || name.startsWith(".")) continue;
        if (statSync(p).isDirectory()) { walk(p); continue; }
        if (!/\.(ts|tsx)$/.test(name) || /\.test\.tsx?$/.test(name)) continue;
        if (p.includes(join("app", "api")) || p.endsWith(join("lib", "apiProxy.ts"))) continue;
        const src = readFileSync(p, "utf8");
        // fetch("/api…"), sendBeacon("/api…"), or a constant holding one that a fetch then uses
        for (const m of src.matchAll(/(fetch\(\s*(["'`]\/api|`\$\{\w+\}\/api|REPORT_PATH)|sendBeacon\(\s*["'`]\/api)/g)) hits.push(`${p}: ${m[0]}`);
      }
    };
    for (const d of ["app", "lib", "components", "contexts"]) walk(join(root, d));
    expect(hits).toEqual([]);
  });
});
