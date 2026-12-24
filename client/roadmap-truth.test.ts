// Stale roadmap lines (owner, 24 Dec 2026: "Continue the improvement"; fix 12 of the ESSA deep dive; plan
// docs/plans/roadmap-truth.md). Lines that still called merged work "on a branch" or "not started", checked against
// GitHub on 24 Dec 2026: PRs 63-69 (currencies 9-N), 106 (Day by day calendar), 148 (Can I afford it), 149 (Yearly
// costs) and 151 (Money you lent) are merged.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const roadmap = readFileSync(join(__dirname, "..", "docs", "ROADMAP.md"), "utf8");
const line = (start: string) => roadmap.split("\n").find((l) => l.startsWith(start)) ?? "";

describe("the roadmap says what is merged", () => {
  it("the phase table", () => {
    expect(line("Phase 6 ")).not.toMatch(/calendar view on a draft branch/);
    expect(line("Phase 9 ")).toMatch(/merged 2026-12-13 to 2026-12-14 \(PRs 63-69\)/);
    expect(line("Phase 10 ")).toMatch(/all three merged 2026-12-22 \(PRs 148, 149, 151\)/);
  });

  it("Phase 10's lines", () => {
    expect(roadmap).not.toMatch(/Built on `s104\/can-i-afford-it`, not merged/);
    expect(roadmap).not.toMatch(/\*\*Yearly costs set aside\*\*: [^\n]*Not started\./);
    expect(roadmap).not.toMatch(/\*\*Money you lent\*\*: [^\n]*Not started\./);
    expect(roadmap).not.toMatch(/Can I afford it\? built on branch `s104\/can-i-afford-it` \(PR open/);
  });

  it("Phase 9-N's status", () => {
    expect(roadmap).not.toMatch(/built on draft branch `s72\/9n-1-currency-list`, stacked on PR 62; not merged/);
  });
});
