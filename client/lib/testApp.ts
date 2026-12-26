// ESSA Test (owner, 25 Dec 2026: "Build both"; plan docs/plans/android-test-build.md): the app GitHub builds after each
// merge for the owner's phone. No store updates it, so it reads GitHub's public list of this repository's releases and
// says when a newer file is there. The website and the store app have no build number here and never ask.
import { isAppBuild } from "./appTarget";

const REPOSITORY = "MradMichael/Finance-Prodigy";
/** The page that lists the test files. */
export const RELEASES_PAGE = `https://github.com/${REPOSITORY}/releases`;
/** GitHub's API, which the test app's content policy lets it call (lib/appShell.ts). */
export const RELEASES_ORIGIN = "https://api.github.com";
export const RELEASES_API = `${RELEASES_ORIGIN}/repos/${REPOSITORY}/releases?per_page=30`;

export interface TestFile { build: number; url: string }

/** This test app's number (the run of .github/workflows/android-test.yml that built it), or null in any other build. */
export function testBuildNumber(): number | null {
  const raw = process.env.NEXT_PUBLIC_ESSA_TEST_BUILD;
  return isAppBuild() && raw && /^[1-9]\d{0,8}$/.test(raw) ? Number(raw) : null;
}

/** The highest-numbered test file in GitHub's answer. Only a file from this repository's own release counts. */
export function newestTestFile(releases: unknown): TestFile | null {
  if (!Array.isArray(releases)) return null;
  let newest: TestFile | null = null;
  for (const r of releases as ({ tag_name?: unknown; draft?: unknown; assets?: unknown } | null)[]) {
    const build = Number(/^phone-test-([1-9]\d{0,8})$/.exec(typeof r?.tag_name === "string" ? r.tag_name : "")?.[1]);
    if (!r || !build || r.draft === true || !Array.isArray(r.assets) || (newest && newest.build >= build)) continue;
    const url = `${RELEASES_PAGE}/download/phone-test-${build}/essa-test-${build}.apk`;
    if ((r.assets as ({ browser_download_url?: unknown } | null)[]).some((a) => a?.browser_download_url === url)) newest = { build, url };
  }
  return newest;
}

/** A file newer than this app, or null: there is none, this isn't the test app, or GitHub didn't answer. */
export async function newerTestFile(ask: typeof fetch = fetch): Promise<TestFile | null> {
  const mine = testBuildNumber();
  if (mine === null) return null;
  try {
    const res = await ask(RELEASES_API, { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
    if (!res.ok) return null;
    const newest = newestTestFile(await res.json());
    return newest && newest.build > mine ? newest : null;
  } catch {
    return null; // offline, or GitHub is down: asked again the next time the app comes into view
  }
}
