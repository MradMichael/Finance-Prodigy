// The Android release build: one version number for every build, signed for Google Play only with the owner's
// upload key from the build's environment, and the key never in the repository. See docs/plans/play-release.md.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { androidVersion } from "./scripts/android-version.mjs";

const root = process.cwd();
const read = (...p: string[]) => readFileSync(join(root, ...p), "utf8");
const pkg = JSON.parse(read("package.json"));
const lock = JSON.parse(read("package-lock.json"));
const appGradle = read("android", "app", "build.gradle");
const releaseWorkflow = read("..", ".github", "workflows", "android-release.yml");
const prWorkflow = read("..", ".github", "workflows", "android.yml");

/** The shell text of every `run:` step, one-line or block. */
function runScripts(workflow: string): string[] {
  const lines = workflow.split("\n");
  const scripts: string[] = [];
  lines.forEach((line, i) => {
    const m = /^(\s*)(?:- )?run:\s*(.*)$/.exec(line);
    if (!m) return;
    if (m[2] !== "|") return void scripts.push(m[2]);
    const indent = m[1].length;
    const body: string[] = [];
    for (let j = i + 1; j < lines.length && (lines[j].trim() === "" || /^\s*/.exec(lines[j])![0].length > indent); j++) body.push(lines[j]);
    scripts.push(body.join("\n"));
  });
  return scripts;
}

describe("androidVersion", () => {
  it("keeps the version as the name Play shows, and makes the build number from it", () => {
    expect(androidVersion("1.0.0")).toEqual({ name: "1.0.0", code: 10000 });
    expect(androidVersion("1.2.3")).toEqual({ name: "1.2.3", code: 10203 });
    expect(androidVersion("0.1.0")).toEqual({ name: "0.1.0", code: 100 });
    expect(androidVersion("12.99.99")).toEqual({ name: "12.99.99", code: 129999 });
  });

  it("gives a higher build number to every later version, as Play requires for each upload", () => {
    const inOrder = ["0.0.1", "0.1.0", "0.1.1", "0.2.0", "0.99.99", "1.0.0", "1.0.1", "1.1.0", "2.0.0", "10.0.0"];
    const codes = inOrder.map((v) => androidVersion(v).code);
    for (let i = 1; i < codes.length; i++) expect(codes[i]).toBeGreaterThan(codes[i - 1]);
  });

  it("refuses a version it can't number", () => {
    for (const bad of ["1.0", "1.0.0-beta", "v1.0.0", "1.100.0", "1.0.100", "0.0.0", "01.0.0", "", "1.0.0 "]) {
      expect(() => androidVersion(bad), bad).toThrow();
    }
  });
});

describe("the app's version", () => {
  it("is set once, in client/package.json, and the lock file agrees", () => {
    expect(() => androidVersion(pkg.version)).not.toThrow();
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[""].version).toBe(pkg.version);
  });

  it("is 1.0.0 or later, the first version meant for Google Play", () => {
    expect(androidVersion(pkg.version).code).toBeGreaterThanOrEqual(10000);
  });

  it("reaches the Android build from package.json, not from numbers typed into build.gradle", () => {
    expect(appGradle).not.toMatch(/versionCode\s+\d/);
    expect(appGradle).not.toMatch(/versionName\s+"/);
    expect(appGradle).toMatch(/file\(["']\.\.\/\.\.\/package\.json["']\)/);
    // The same rule as androidVersion: three parts, each 0 to 99, major*10000 + minor*100 + patch.
    expect(appGradle).toMatch(/\* 10000 \+ .*\* 100 \+/);
    expect(appGradle).toMatch(/> 99/);
  });
});

describe("signing", () => {
  const names = ["ESSA_UPLOAD_KEYSTORE", "ESSA_UPLOAD_STORE_PASSWORD", "ESSA_UPLOAD_KEY_ALIAS", "ESSA_UPLOAD_KEY_PASSWORD"];

  it("takes the upload key and its passwords only from the build's environment", () => {
    for (const n of names) expect(appGradle).toContain(`System.getenv("${n}")`);
    expect(appGradle).not.toMatch(/(storePassword|keyPassword|keyAlias)\s+["']/);
    expect(appGradle).not.toMatch(/storeFile\s+file\(\s*["']/);
  });

  it("signs the release build only when the key is given, so an ordinary build needs no key", () => {
    expect(appGradle).toMatch(/if \(uploadKeystore\)\s*\{\s*signingConfig signingConfigs\.release/);
  });

  it("keeps key files out of git", () => {
    for (const file of [["android", ".gitignore"], ["..", ".gitignore"]]) {
      const ignored = read(...file).split("\n").map((l) => l.trim());
      expect(ignored).toContain("*.jks");
      expect(ignored).toContain("*.keystore");
    }
    const keyFiles: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (["node_modules", "build", ".gradle"].includes(name)) continue;
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(jks|keystore|p12|pfx)$/i.test(name)) keyFiles.push(relative(root, p));
      }
    };
    walk(join(root, "android"));
    expect(keyFiles).toEqual([]);
  });
});

describe("the release workflow", () => {
  it("runs only when started by hand, and only from main", () => {
    const on = /^on:\n([\s\S]*?)\n\S/m.exec(releaseWorkflow)![1];
    expect(on.trim()).toBe("workflow_dispatch:");
    expect(releaseWorkflow).toMatch(/if: github\.ref == 'refs\/heads\/main'/);
    expect(releaseWorkflow).toMatch(/permissions:\n\s+contents: read/);
  });

  it("refuses to build without the live server address", () => {
    expect(releaseWorkflow).toContain("NEXT_PUBLIC_ESSA_API_BASE: ${{ vars.ESSA_API_BASE }}");
    expect(releaseWorkflow).not.toContain("example.invalid");
  });

  it("puts the key in the runner's temporary folder, hands secrets over through env, and always removes the key", () => {
    expect(releaseWorkflow).toMatch(/base64 -d > "\$RUNNER_TEMP\/upload\.jks"/);
    expect(releaseWorkflow).toMatch(/ESSA_UPLOAD_KEYSTORE: \$\{\{ runner\.temp \}\}\/upload\.jks/);
    for (const script of runScripts(releaseWorkflow)) expect(script).not.toContain("${{ secrets.");
    expect(releaseWorkflow).toMatch(/if: always\(\)\n\s+run: rm -f "\$RUNNER_TEMP\/upload\.jks"/);
  });

  it("builds the bundle Play takes, checks it's signed, and keeps it for a few days only", () => {
    expect(releaseWorkflow).toContain("./gradlew bundleRelease --no-daemon");
    expect(releaseWorkflow).toMatch(/jarsigner -verify/);
    expect(releaseWorkflow).toMatch(/outputs\/bundle\/release\/\*\.aab/);
    expect(Number(/retention-days: (\d+)/.exec(releaseWorkflow)![1])).toBeLessThanOrEqual(7);
  });
});

describe("the pull request build", () => {
  it("also builds the release bundle, unsigned, so a shrinking problem shows before a release", () => {
    expect(prWorkflow).toContain("./gradlew bundleRelease --no-daemon");
    expect(prWorkflow).not.toContain("secrets.");
  });

  it("checks the built app carries the version from package.json", () => {
    expect(prWorkflow).toContain("node scripts/android-version.mjs");
    expect(prWorkflow).toMatch(/aapt2" dump badging/);
  });
});
