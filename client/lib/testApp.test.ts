// ESSA Test (owner, 25 Dec 2026: "Build both", second of two; plan docs/plans/android-test-build.md): the test app asks
// GitHub's public list of releases whether a newer file is there. Only that build asks, it sends nothing of the
// person's, and a link is offered only when it is this repository's own file.
import { it, expect, describe, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { testBuildNumber, newestTestFile, newerTestFile, RELEASES_API, RELEASES_PAGE } from "./testApp";
import { appHead } from "./appShell";
import { syncStopText, updateWords, updateUrl, APP_UPDATE } from "./appUpdate";

afterEach(() => { vi.unstubAllEnvs(); });
const asTestApp = (n = "57") => {
  vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "app");
  vi.stubEnv("NEXT_PUBLIC_ESSA_API_BASE", "https://api.example.test");
  vi.stubEnv("NEXT_PUBLIC_ESSA_TEST_BUILD", n);
};
const url = (n: number | string) => `https://github.com/MradMichael/Finance-Prodigy/releases/download/phone-test-${n}/essa-test-${n}.apk`;
const release = (n: number | string, over: object = {}) => ({ tag_name: `phone-test-${n}`, draft: false, assets: [{ name: `essa-test-${n}.apk`, browser_download_url: url(n) }], ...over });
const answers = (body: unknown, ok = true) => vi.fn(async () => ({ ok, json: async () => body }) as Response);

describe("which build this is", () => {
  it("has a number only in the test app: not on the website, not in the store app", () => {
    vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "app");
    vi.stubEnv("NEXT_PUBLIC_ESSA_TEST_BUILD", "");
    expect(testBuildNumber()).toBeNull();
    asTestApp();
    expect(testBuildNumber()).toBe(57);
    vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "");
    expect(testBuildNumber()).toBeNull();
    for (const bad of ["0", "-1", "5x", "1.5"]) { asTestApp(bad); expect(testBuildNumber(), bad).toBeNull(); }
  });
});

describe("the newest file on the Releases page", () => {
  it("is the highest number, whatever order GitHub lists them in", () => {
    expect(newestTestFile([release(9), release(101), release(58)])).toEqual({ build: 101, url: url(101) });
  });

  it("ignores drafts, other releases and a release without its file", () => {
    expect(newestTestFile([release(60, { draft: true }), release(61, { assets: [] }), { tag_name: "v2.0.0", assets: [] }, release(58)])).toEqual({ build: 58, url: url(58) });
  });

  it("never offers a file from anywhere else", () => {
    const elsewhere = release(70, { assets: [{ name: "essa-test-70.apk", browser_download_url: "https://example.test/essa-test-70.apk" }] });
    expect(newestTestFile([elsewhere])).toBeNull();
  });

  it("reads an answer that isn't a list as nothing", () => {
    for (const odd of [null, {}, "x", [null, 3, {}]]) expect(newestTestFile(odd)).toBeNull();
  });
});

describe("asking GitHub", () => {
  it("offers a newer file, and nothing when this is the newest", async () => {
    asTestApp("57");
    expect(await newerTestFile(answers([release(58)]))).toEqual({ build: 58, url: url(58) });
    expect(await newerTestFile(answers([release(57), release(56)]))).toBeNull();
  });

  it("sends a plain read: no credentials, no body, no referrer", async () => {
    asTestApp();
    const ask = answers([]);
    await newerTestFile(ask);
    expect(ask).toHaveBeenCalledTimes(1);
    const [to, init] = ask.mock.calls[0] as unknown as [string, RequestInit];
    expect(to).toBe(RELEASES_API);
    expect(init).toEqual({ credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
  });

  it("never asks outside the test app", async () => {
    vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "app");
    const ask = answers([release(58)]);
    expect(await newerTestFile(ask)).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });

  it("stays quiet when GitHub can't be reached or refuses", async () => {
    asTestApp();
    expect(await newerTestFile(vi.fn(async () => { throw new Error("offline"); }))).toBeNull();
    expect(await newerTestFile(answers([release(58)], false))).toBeNull();
  });
});

describe("the content policy", () => {
  it("lets only the test app call GitHub's API, besides ESSA's server", () => {
    asTestApp();
    expect(appHead().csp).toContain("connect-src 'self' https://api.example.test https://api.github.com;");
    vi.stubEnv("NEXT_PUBLIC_ESSA_TEST_BUILD", "");
    expect(appHead().csp).toContain("connect-src 'self' https://api.example.test;");
    expect(appHead().csp).not.toContain("github");
  });
});

describe("when syncing stops because the app is too old", () => {
  it("the test app points to its own files, not to Google Play, where ESSA isn't published", () => {
    asTestApp();
    expect(updateUrl()).toBe(RELEASES_PAGE);
    for (const kind of ["newer", "outdated"] as const) {
      expect(syncStopText(kind, "web")).toBe(updateWords()[kind]);
      expect(updateWords()[kind]).toMatch(/stopped syncing\. Install the newest ESSA Test\. Until then, changes stay on this phone\.$/);
      expect(updateWords()[kind]).not.toMatch(/Google Play|Reload/);
    }
    expect(updateWords().open).toBe("Open the download page");
  });

  it("the store app still says Google Play", () => {
    vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "app");
    expect(updateWords()).toBe(APP_UPDATE);
    expect(updateUrl()).toMatch(/^https:\/\/play\.google\.com\//);
  });
});

describe("the workflow and this file agree", () => {
  const workflow = readFileSync(join(process.cwd(), "..", ".github", "workflows", "android-test.yml"), "utf8");
  it("on the build number, the release's tag and the file's name", () => {
    expect(workflow).toContain("NEXT_PUBLIC_ESSA_TEST_BUILD: ${{ github.run_number }}");
    expect(workflow).toContain('gh release create "phone-test-$BUILD" "essa-test-$BUILD.apk"');
  });
});
