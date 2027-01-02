// App plan item 1 (owner, 2026-12-12): the root layout's <head> in each build (lib/appShell.ts decides it).
// Website: no meta policy (the response header carries it) and the service worker registers.
// App: the content policy as a <meta> tag, and no service worker.
import { describe, it, expect, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import RootLayout from "./layout";

const saved = { target: process.env.NEXT_PUBLIC_ESSA_TARGET, base: process.env.NEXT_PUBLIC_ESSA_API_BASE };
afterEach(() => {
  for (const [k, v] of [["NEXT_PUBLIC_ESSA_TARGET", saved.target], ["NEXT_PUBLIC_ESSA_API_BASE", saved.base]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

const render = () => renderToStaticMarkup(<RootLayout><p>page</p></RootLayout>);

describe("the root layout's head", () => {
  it("website build: registers the service worker and has no meta policy", () => {
    delete process.env.NEXT_PUBLIC_ESSA_TARGET;
    const html = render();
    expect(html).toContain("serviceWorker.register");
    expect(html).not.toContain('http-equiv="Content-Security-Policy"');
  });

  it("app build: carries the policy as a meta tag, ahead of the layout's own scripts, and registers no service worker", () => {
    process.env.NEXT_PUBLIC_ESSA_TARGET = "app";
    process.env.NEXT_PUBLIC_ESSA_API_BASE = "https://api.example.test";
    const html = render();
    expect(html).not.toContain("serviceWorker.register");
    const head = /<head>([\s\S]*?)<\/head>/.exec(html)![1];
    expect(head.startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true); // Next adds its own tags above it when built
    expect(head).toContain("connect-src &#x27;self&#x27; https://api.example.test");
  });

  it("the language is settled before anything shows, and the screens are behind it", () => {
    delete process.env.NEXT_PUBLIC_ESSA_TARGET;
    const html = render();
    expect(/<head>([\s\S]*?)<\/head>/.exec(html)![1]).toContain("essa_language");
    expect(html).toContain('<html lang="en">');
    expect(html).toContain("<p>page</p>");
  });
});
