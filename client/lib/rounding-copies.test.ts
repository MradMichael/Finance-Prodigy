// The last copies of the old cent rounding (owner, 24 Dec 2026: "Continue the improvement"; fix 9 of the ESSA deep
// dive; plan docs/plans/rounding-copies.md). Math.round(x * 100) / 100 rounds a half cent such as 1.005 down, because
// 1.005 * 100 is 100.49999999999999 in floating point; roundMoney (lib/localData.ts) rounds it up, as the rest of the
// app does. Each money figure below goes through roundMoney.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { logAgainEntry } from "./logAgain";
import { buildForeignEntry } from "./foreignCash";
import { buildTrip } from "./trips";
import type { StoredTransaction } from "./localData";

describe("half a cent rounds up, as roundMoney does", () => {
  it("in Log again's amount", () => {
    const t = { id: "t1", amount: 1.005, currency: "USD", bucket: "WANTS", description: "Coffee", date: "2026-12-20", paymentMethod: "cash", createdAt: "2026-12-20T08:00:00.000Z" } as StoredTransaction;
    expect(logAgainEntry(t, [])!.amount).toBe("1.01");
  });

  it("in a foreign cash entry", () => {
    expect(buildForeignEntry({ kind: "spend", code: "EUR", amount: 1.005, date: "2026-12-20", description: "Bread" }).amount).toBe(1.01);
  });

  it("in a trip's budgets", () => {
    const r = buildTrip({ name: "Paris", startDate: "2027-03-01", endDate: "2027-03-05", budgetUSD: 1.005, categoryBudgetsUSD: { food: 2.675 } });
    if (!r.ok) throw new Error(r.reason);
    expect(r.trip.budgetUSD).toBe(1.01);
    expect(r.trip.categoryBudgetsUSD).toEqual({ food: 2.68 });
  });
});

describe("no money figure keeps the old copy", () => {
  const files = ["lib/computeDashboard.ts", "lib/foreignCash.ts", "lib/trips.ts", "lib/logAgain.ts", "components/CloseCycleModal.tsx"];
  for (const f of files) {
    it(f, () => {
      const lines = readFileSync(join(__dirname, "..", f), "utf8").split("\n")
        .filter((l) => /Math\.round\([^)]*\* ?100\) ?\/ ?100/.test(l))
        .filter((l) => !/paceRatio/.test(l)); // a ratio, not money
      expect(lines).toEqual([]);
    });
  }
});
