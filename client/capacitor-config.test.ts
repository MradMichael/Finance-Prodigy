// App plan item 2 (owner, 2026-12-12): the Capacitor project that wraps the app build (item 1) for Android.
// What the wrapper must agree with: it bundles client/out (what `npm run build:app` writes), serves it from
// https://localhost (the origin the server's APP_ORIGINS lists, server/src/lib/allowedOrigins.ts), and never loads
// the website from the internet (a wrapper of a live website is what the App Store rejects, guideline 4.2).
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const config = JSON.parse(readFileSync(join(root, "capacitor.config.json"), "utf8"));
const read = (...p: string[]) => readFileSync(join(root, ...p), "utf8");

describe("capacitor.config.json", () => {
  it("names the app ESSA and bundles the app build's output folder", () => {
    expect(config.appName).toBe("ESSA");
    expect(config.webDir).toBe("out");
    expect(read("scripts", "build-app.mjs")).toMatch(/client\/out/); // premise: the app build writes there
  });

  it("has a permanent reverse-domain app id", () => {
    expect(config.appId).toMatch(/^[a-z][a-z0-9]*(\.[a-z][a-z0-9_]*){2,}$/);
  });

  it("serves the bundled pages from https://localhost, the origin the server allows", () => {
    expect(config.server?.androidScheme ?? "https").toBe("https");
    expect(config.server?.hostname ?? "localhost").toBe("localhost");
    expect(read("..", "server", ".env.example")).toMatch(/APP_ORIGINS=https:\/\/localhost/);
  });

  it("never loads a live website in place of the bundled files", () => {
    expect(config.server?.url).toBeUndefined();
    expect(config.server?.cleartext).not.toBe(true);
    expect(config.android?.allowMixedContent).not.toBe(true);
  });
});

describe("the Android project", () => {
  it("exists, with the app id the config names", () => {
    const gradle = read("android", "app", "build.gradle");
    expect(gradle).toContain(`applicationId "${config.appId}"`);
  });

  it("targets Android 16 (API 36), which Google Play requires for new apps since 31 Aug 2026", () => {
    const vars = read("android", "variables.gradle");
    expect(Number(/targetSdkVersion\s*=\s*(\d+)/.exec(vars)?.[1])).toBeGreaterThanOrEqual(36);
    expect(Number(/compileSdkVersion\s*=\s*(\d+)/.exec(vars)?.[1])).toBeGreaterThanOrEqual(36);
  });

  it("keeps the bundled pages and build output out of the repository", () => {
    expect(existsSync(join(root, "android", ".gitignore"))).toBe(true);
    const ignored = read("android", ".gitignore") + read("android", "app", ".gitignore");
    expect(ignored).toMatch(/assets\/public/);
    expect(ignored).toMatch(/build/);
  });

  it("doesn't let Android back up the app's data to Google's cloud, where ESSA's privacy page doesn't say it goes", () => {
    const manifest = read("android", "app", "src", "main", "AndroidManifest.xml");
    expect(manifest).toMatch(/android:allowBackup="false"/);
  });

  it("doesn't copy the app's data to a new phone either (Android 12+ ignores allowBackup for phone-to-phone copies)", () => {
    const manifest = read("android", "app", "src", "main", "AndroidManifest.xml");
    expect(manifest).toMatch(/android:dataExtractionRules="@xml\/data_extraction_rules"/);
    const rules = read("android", "app", "src", "main", "res", "xml", "data_extraction_rules.xml");
    for (const section of ["cloud-backup", "device-transfer"]) {
      const body = new RegExp(`<${section}[^>]*>([\\s\\S]*?)</${section}>`).exec(rules)?.[1] ?? "";
      for (const domain of ["root", "file", "database", "sharedpref", "external"]) {
        expect(body, `${section} excludes ${domain}`).toMatch(new RegExp(`<exclude domain="${domain}" path="\\."`));
      }
    }
  });
});

describe("permissions the store app asks for", () => {
  it("doesn't take the exact-alarm permission local notifications declares (Play keeps it for alarm and calendar apps; a 9 AM reminder needn't be exact)", () => {
    const manifest = read("android", "app", "src", "main", "AndroidManifest.xml");
    expect(manifest).toMatch(/xmlns:tools="http:\/\/schemas.android.com\/tools"/);
    expect(manifest).toMatch(/<uses-permission\s+android:name="android.permission.SCHEDULE_EXACT_ALARM"\s+tools:node="remove"\s*\/>/);
  });
});

describe("files other apps may open (item 6, the share sheet)", () => {
  const paths = () => read("android", "app", "src", "main", "res", "xml", "file_paths.xml");
  it("lets the share sheet open only the app cache's exports folder (lib/phoneShare.ts writes there)", () => {
    expect(paths()).toMatch(/<cache-path\s+name="exports"\s+path="exports\/"\s*\/>/);
    expect(read("lib", "phoneShare.ts")).toMatch(/const FOLDER = "exports";/);
  });
  it("opens nothing else: no shared storage, no whole cache, no app files", () => {
    const entries = paths().match(/<[a-z-]+-path\b[^>]*>/g) ?? [];
    expect(entries).toHaveLength(1);
  });
  it("names the provider the share plugin looks for (the app id + .fileprovider)", () => {
    expect(read("android", "app", "src", "main", "AndroidManifest.xml")).toMatch(/android:authorities="\$\{applicationId\}\.fileprovider"/);
  });
});

describe("the cloud build (.github/workflows/android.yml)", () => {
  const wf = read("..", ".github", "workflows", "android.yml");

  it("builds the bundled app first, then the Android project from it", () => {
    const steps = ["npm run build:app", "npx cap sync android", "./gradlew assembleDebug"].map((s) => wf.indexOf(s));
    expect(steps.every((i) => i > 0)).toBe(true);
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
  });

  it("uses Node 24 (Capacitor's command line refuses older) and Java 21", () => {
    expect(wf).toMatch(/node-version:\s*24/);
    expect(wf).toMatch(/java-version:\s*21/);
  });

  it("only reads the repository and touches no signing key or store", () => {
    expect(wf).toMatch(/permissions:\s*\n\s*contents:\s*read/);
    expect(wf).not.toMatch(/secrets\./);
    expect(wf).not.toMatch(/ESSA_UPLOAD_/);
    expect(wf).not.toMatch(/upload-google-play|fastlane/i);
  });
});
