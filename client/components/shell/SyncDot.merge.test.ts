// TODO 153 (owner, 2026-12-09), F1 extended (reported): the conflict's long text sent people to Profile to "resolve",
// where Restore was one of the ways; it now names Merge.
import { it, expect } from "vitest";
import { syncStatusLongLabel, syncStatusShortLabel } from "./SyncDot";

it("the conflict's long text points to Merge", () => {
  expect(syncStatusLongLabel("conflict")).toBe("Sync conflict — server has newer data. Use Merge in Profile.");
});

it("its short text is unchanged", () => {
  expect(syncStatusShortLabel("conflict")).toBe("Sync conflict");
});
