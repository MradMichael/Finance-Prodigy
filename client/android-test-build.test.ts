// The phone test app (owner, 25 Dec 2026: "Build both"; plan docs/plans/android-test-build.md): after a merge to main,
// GitHub builds "ESSA Test" and puts the file on the repository's Releases page. Held in place here: it's an app of its
// own beside ESSA, every file is signed with one test key and numbered higher than the last (Android installs over the
// old one, keeping its data, only then), and the key reaches nothing but the two steps that need it.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const read = (...p: string[]) => {
  const file = join(root, ...p);
  return existsSync(file) ? readFileSync(file, "utf8") : "";
};
const gradle = read("android", "app", "build.gradle");
const workflow = read("..", ".github", "workflows", "android-test.yml");
const prWorkflow = read("..", ".github", "workflows", "android.yml");
const names = read("android", "app", "src", "phoneTest", "res", "values", "strings.xml");
/** One job's text, from its name to the next job. */
const job = (name: string) => new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z]+:\\n|$)`).exec(workflow)?.[1] ?? "";

describe("the phoneTest build", () => {
  const block = /phoneTest \{\s*initWith release[\s\S]*?\n {8}\}/.exec(gradle)?.[0] ?? "";

  it("starts from the release build, so it's shrunk like the store's and can't be opened with a debugger", () => {
    expect(block).not.toBe("");
    expect(block).not.toMatch(/debuggable\s+true/);
    expect(block).toMatch(/matchingFallbacks = \['release'\]/); // the plugins have no phoneTest build of their own
  });

  it("is an app of its own, so it never replaces ESSA or shares its data", () => {
    expect(block).toMatch(/applicationIdSuffix "\.test"/);
    expect(names).toMatch(/<string name="app_name">ESSA Test<\/string>/);
    expect(names).toMatch(/<string name="title_activity_main">ESSA Test<\/string>/);
  });

  it("is signed with the test key only, taken from the build's environment, never the Play upload key", () => {
    for (const n of ["ESSA_TEST_KEYSTORE", "ESSA_TEST_KEY_ALIAS", "ESSA_TEST_KEY_PASSWORD"]) expect(gradle).toContain(`System.getenv("${n}")`);
    expect(block).toMatch(/signingConfig testKeystore \? signingConfigs\.phoneTest : null/);
    expect(block).not.toMatch(/uploadKeystore|signingConfigs\.release/);
  });

  it("carries the build number as its version code, which Android wants to rise with each update", () => {
    expect(gradle).toContain('System.getenv("ESSA_TEST_BUILD_NUMBER")');
    expect(gradle).toMatch(/withBuildType\("phoneTest"\)/);
    expect(gradle).toMatch(/versionCode\.set\(testBuildNumber/);
  });
});

describe("the workflow after a merge (.github/workflows/android-test.yml)", () => {
  it("runs on main only: after a merge that touches the client, or by hand", () => {
    const on = /^on:\n([\s\S]*?)\n\S/m.exec(workflow)?.[1] ?? "";
    expect(on).toMatch(/push:\n\s+branches: \[main\]\n\s+paths:\n\s+- "client\/\*\*"/);
    expect(on).toMatch(/workflow_dispatch:/);
    expect(on).not.toMatch(/pull_request/); // a pull request, a fork's above all, never reaches the key
    expect(job("build")).toMatch(/if: github\.ref == 'refs\/heads\/main'/);
  });

  it("refuses to build without the live server's address, and checks the address is in the built pages", () => {
    expect(workflow).toContain("NEXT_PUBLIC_ESSA_API_BASE: ${{ vars.ESSA_API_BASE }}");
    expect(workflow).not.toContain("example.invalid");
    expect(workflow).toMatch(/grep -rqF "\$NEXT_PUBLIC_ESSA_API_BASE" out/);
  });

  it("skips quietly until the owner has added the key, rather than failing every merge", () => {
    expect(workflow).toMatch(/::notice::/);
    expect(workflow).toMatch(/ready=false/);
  });

  it("only the publish job may write to the repository, and it never sees the key", () => {
    expect(workflow).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(job("publish")).toMatch(/permissions:\n\s+contents: write/);
    expect(job("publish")).not.toContain("secrets.");
    expect(job("publish")).not.toMatch(/npm|gradlew|checkout/);
    expect(workflow.match(/contents: write/g)).toHaveLength(1);
  });

  it("hands secrets over through a step's env, keeps the key in the temporary folder, and always removes it", () => {
    const uses = workflow.split("\n").filter((l) => l.includes("secrets."));
    expect(uses.length).toBeGreaterThan(0);
    for (const l of uses) expect(l).toMatch(/^ {10}[A-Z_]+: \$\{\{ secrets\.ESSA_TEST_[A-Z0-9_]+ \}\}$/);
    expect(workflow).toMatch(/base64 -d > "\$RUNNER_TEMP\/essa-test\.jks"/);
    expect(workflow).toMatch(/if: always\(\)[^\n]*\n\s+run: rm -f "\$RUNNER_TEMP\/essa-test\.jks"/);
    expect(workflow).not.toContain("ESSA_UPLOAD_");
  });

  it("numbers each file by the run, checks its signature, and puts it on the Releases page as a pre-release", () => {
    expect(workflow).toContain("ESSA_TEST_BUILD_NUMBER: ${{ github.run_number }}");
    expect(workflow).toMatch(/apksigner" verify/);
    expect(job("publish")).toMatch(/gh release create "phone-test-\$BUILD"[\s\S]*--prerelease/);
  });

  it("puts nothing from a commit message into a shell script's text", () => {
    expect(workflow).not.toMatch(/github\.event\.head_commit|github\.event\.commits/);
  });

  it("keeps the newest five files and touches no other release", () => {
    expect(job("publish")).toMatch(/startswith\("phone-test-"\)/);
    expect(job("publish")).toMatch(/\.\[5:\]/);
  });
});

describe("the pull request build", () => {
  it("builds the test app too, signed with a key made for that run and thrown away, so a break shows before a merge", () => {
    expect(prWorkflow).toContain("keytool -genkeypair");
    expect(prWorkflow).toContain("assemblePhoneTest");
    expect(prWorkflow).toMatch(/com\.mradmichael\.essa\.test/);
    expect(prWorkflow).not.toContain("secrets.");
  });
});
