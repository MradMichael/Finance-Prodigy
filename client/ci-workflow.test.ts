// CI gaps (owner, 24 Dec 2026: "Continue the improvement"; fix 11 of the ESSA deep dive; plan docs/plans/ci-gaps.md).
// What CI promises, held in place: it runs on a pull request into any branch (so a stacked one is checked too), reports
// test coverage and a dependency audit without blocking on them, and the Node version for local runs matches CI's.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ci = readFileSync(join(__dirname, "..", ".github", "workflows", "ci.yml"), "utf8");
const triggers = ci.slice(ci.indexOf("on:"), ci.indexOf("jobs:"));

describe("CI", () => {
  it("runs on a pull request into any branch, not only main", () => {
    expect(triggers).toMatch(/pull_request:\s*\n\s*workflow_dispatch:/);
    expect(triggers).not.toMatch(/pull_request:\s*\n\s*branches:/);
  });

  it("still runs on a push to main", () => {
    expect(triggers).toMatch(/push:\s*\n\s*branches: \[main\]/);
  });

  it("runs the plain tests in every leg, and reports coverage on a push to main as an artifact, not blocking", () => {
    expect(ci).toMatch(/\n      - run: npm test\n/);
    expect(ci).toMatch(/if: matrix\.tz == 'UTC' && github\.event_name == 'push'\s*\n\s*name: Coverage report\s*\n\s*continue-on-error: true\s*\n\s*run: npm run test:coverage/);
    expect(ci).toMatch(/uses: actions\/upload-artifact@v7[\s\S]*name: client-coverage/);
  });

  it("audits dependencies on both sides, reported but not blocking", () => {
    const audits = ci.match(/- name: Dependency audit[^\n]*\n\s*continue-on-error: true\n\s*run: npm audit --omit=dev --audit-level=high/g) ?? [];
    expect(audits).toHaveLength(2);
  });

  it("local runs use CI's Node version", () => {
    expect(readFileSync(join(__dirname, "..", ".nvmrc"), "utf8").trim()).toBe("24");
    expect(ci.match(/node-version: (\d+)/g)?.every((m) => m.endsWith("24"))).toBe(true);
  });
});
