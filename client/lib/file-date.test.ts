// docs/plans/import-file-date.md: the question before an import gives the file's own date, read from the newest change in it.
import { it, expect } from "vitest";
import { newestChangeIn } from "./fileDate";

const NOW = new Date("2026-12-26T12:00:00.000Z");

it("the newest change anywhere in the file: an entry, another row, a setting, the lira rate", () => {
  const file = {
    transactions: [{ id: "a", createdAt: "2026-12-01T08:00:00.000Z" }, { id: "b", createdAt: "2026-12-02T08:00:00.000Z", updatedAt: "2026-12-10T08:00:00.000Z" }],
    goals: [{ id: "g", createdAt: "2026-11-01T08:00:00.000Z" }],
  };
  expect(newestChangeIn(file, NOW)).toBe("2026-12-10T08:00:00.000Z");
  expect(newestChangeIn({ ...file, goals: [{ id: "g", updatedAt: "2026-12-11T08:00:00.000Z" }] }, NOW)).toBe("2026-12-11T08:00:00.000Z");
  expect(newestChangeIn({ ...file, settingsUpdatedAt: { income: "2026-12-12T08:00:00.000Z" } }, NOW)).toBe("2026-12-12T08:00:00.000Z");
  expect(newestChangeIn({ ...file, lbpRateUpdatedAt: "2026-12-13T08:00:00.000Z" }, NOW)).toBe("2026-12-13T08:00:00.000Z");
});

it("times written with another offset are compared as times", () => {
  expect(newestChangeIn({ transactions: [{ updatedAt: "2026-12-10T10:00:00.000+02:00" }, { updatedAt: "2026-12-10T09:00:00.000Z" }] }, NOW)).toBe("2026-12-10T09:00:00.000Z");
});

it("no date when the file has none to give, and never one that isn't a past time", () => {
  expect(newestChangeIn({ transactions: [] }, NOW)).toBeNull();
  expect(newestChangeIn({ transactions: [{ id: "a", date: "2026-12-01" }, null, 5, { updatedAt: "yesterday" }, { updatedAt: 12 }] }, NOW)).toBeNull();
  expect(newestChangeIn({ transactions: [{ updatedAt: "2031-01-01T00:00:00.000Z" }, { updatedAt: "2026-12-01T00:00:00.000Z" }] }, NOW)).toBe("2026-12-01T00:00:00.000Z");
  expect(newestChangeIn(null, NOW)).toBeNull();
});
