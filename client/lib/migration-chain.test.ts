// The owner's rule (2026-12-04): every change to how data is stored bumps the schema version. Each bump needs its step in the
// real migration table, or the chain has a gap: a copy from before the gap stops partway, and is stamped current anyway (the
// final stamp hides it until the next real step is skipped). This checks the real table, not a synthetic one: it runs from 0
// to the version before the current one, one step per version, in order.
import { it, expect } from "vitest";
import { MIGRATIONS, CURRENT_SCHEMA_VERSION } from "./localData";

it("the real migration chain runs 0 to the current version, with no gap", () => {
  expect(MIGRATIONS.map((s) => s.fromVersion)).toEqual(Array.from({ length: CURRENT_SCHEMA_VERSION }, (_, i) => i));
});
