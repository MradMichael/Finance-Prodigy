// Deleted goals, debts, bills, trips, assets, tracked balances and loans are kept 30 days, as entries are
// (docs/plans/four-from-the-audit.md, 4): out of every list and figure at once, put back whole, and the same on every device.
import { describe, it, expect } from "vitest";
import {
  CURRENT_SCHEMA_VERSION, DEFAULT_DATA, edited, isCycleConfirmed, isFromNewerVersion, migrateFinancials, recordDeletion, resetFinancials,
  type KeptCollection, type LocalFinancials, type StoredRecurring, type StoredTransaction,
} from "./localData";
import { computeDashboard } from "./computeDashboard";
import { deleteItem, forgetItem, restorable, restoreItem, unexpiredDeleted } from "./recentlyDeleted";
import { mergeFinancials, restoreFromExport, unknownFieldsOf } from "./syncMerge";
import { seenOf } from "./syncSeen";
import { deleteLent } from "./lent";
import { deleteTrip } from "./trips";

const at = (iso: string) => new Date(iso);
const T0 = at("2026-12-01T10:00:00.000Z"), T1 = at("2026-12-02T10:00:00.000Z"), T2 = at("2026-12-03T10:00:00.000Z");
const day = (n: number) => new Date(T0.getTime() + n * 86_400_000);

const RENT = { id: "r1", name: "Rent", amount: 500, currency: "USD", bucket: "NEEDS", frequency: "monthly", startDate: "2026-01-01", endDate: null, totalAmount: null, createdAt: "2026-01-01T09:00:00.000Z" } as unknown as StoredRecurring;
const tx = (id: string, o: Partial<StoredTransaction> = {}) => ({ id, amount: 500, currency: "USD", bucket: "NEEDS", description: "Rent", date: "2026-11-01", paymentMethod: "cash", ...o }) as StoredTransaction;
const FULL = migrateFinancials({
  ...DEFAULT_DATA, income: 3000,
  goals: [{ id: "g1", name: "Laptop", emoji: "💻", targetAmount: 1200, currentAmount: 300, openingAmount: 300, currency: "USD", targetDate: "2027-06-01" }, { id: "g2", name: "Piano", emoji: "🎹", targetAmount: 900, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate: "2027-09-01" }],
  debts: [{ id: "d1", name: "Car", balance: 5000, openingBalance: 5000, apr: 4, minPayment: 100, currency: "USD", createdAt: "2026-10-01T09:00:00.000Z" }],
  recurring: [RENT],
  trips: [{ id: "t1", name: "Lisbon", startDate: "2026-11-02", endDate: "2026-11-09", budgetUSD: 1200, createdAt: "2026-10-12T09:00:00.000Z", updatedAt: "2026-10-12T09:00:00.000Z" }],
  assets: [{ id: "a1", name: "Car", value: 9000, currency: "USD" }],
  trackedBalances: [{ id: "b1", name: "Wallet", paymentMethod: "cash", startingBalance: 200, startingDate: "2026-11-01", currency: "USD" }],
  moneyLent: [{ id: "l1", person: "Rami", amount: 200, currency: "USD", date: "2026-10-01", repayments: [] }],
} as unknown as LocalFinancials);
const KEYS: [KeptCollection, string][] = [["goals", "g1"], ["debts", "d1"], ["recurring", "r1"], ["trips", "t1"], ["assets", "a1"], ["trackedBalances", "b1"], ["moneyLent", "l1"]];
const ids = (d: LocalFinancials, c: KeptCollection) => ((d[c] ?? []) as { id: string }[]).map((x) => x.id);
const itemOf = (d: LocalFinancials, c: KeptCollection, key: string) => ((d[c] ?? []) as { id: string }[]).find((x) => x.id === key);

describe.each(KEYS)("deleting from %s", (c, key) => {
  const gone = deleteItem(FULL, c, key, T0);

  it("takes it out of the list, records the deletion and keeps it", () => {
    expect(ids(gone, c)).not.toContain(key);
    expect(gone.deletedKeys?.[c]?.map((t) => t.key)).toContain(key);
    expect(restorable(gone, T1).map((x) => [x.collection, x.key, x.item])).toEqual([[c, key, itemOf(FULL, c, key)]]);
  });

  it("puts it back as it was, as an edit made then, and off the list", () => {
    const back = restoreItem(gone, c, key, T1);
    expect(itemOf(back, c, key)).toEqual(edited(itemOf(FULL, c, key)!, T1.toISOString()));
    expect(restorable(back, T1)).toEqual([]);
  });

  it("a merge with a device that still has it: deleted on both, and either can put it back", () => {
    for (const [a, b] of [[gone, FULL], [FULL, gone]]) {
      for (const seen of [undefined, seenOf(FULL)]) {
        const m = mergeFinancials(a, b, T1, seen).data;
        expect(ids(m, c)).not.toContain(key);
        expect(restorable(m, T1).map((x) => x.key)).toEqual([key]);
      }
    }
  });

  it("put back on one device: it comes back on the other, which deleted it too", () => {
    const back = restoreItem(gone, c, key, T1);
    for (const [a, b] of [[back, gone], [gone, back]]) {
      const m = mergeFinancials(a, b, T2, seenOf(gone)).data;
      expect(ids(m, c)).toContain(key);
      expect(restorable(m, T2)).toEqual([]);
    }
  });

  it("deleted again after that: the later deletion holds", () => {
    const again = deleteItem(restoreItem(gone, c, key, T1), c, key, T2);
    for (const [a, b] of [[again, gone], [gone, again]]) {
      const m = mergeFinancials(a, b, T2).data;
      expect(ids(m, c)).not.toContain(key);
      expect(restorable(m, T2).map((x) => x.deletedAt)).toEqual([T2.toISOString()]);
    }
  });
});

describe("what a deletion changes", () => {
  const figures = (d: LocalFinancials) => ({ ...computeDashboard(d), anchor: null }); // the moment it was worked out
  it("every figure is what it was when a deletion kept nothing", () => {
    const plain = { ...FULL, debts: [], assets: [], deletedKeys: recordDeletion({ ...FULL, deletedKeys: recordDeletion(FULL, "debts", "d1", T0) }, "assets", "a1", T0) } as LocalFinancials;
    expect(figures(deleteItem(deleteItem(FULL, "debts", "d1", T0), "assets", "a1", T0))).toEqual(figures(plain));
  });

  it("an id that isn't there changes nothing", () => {
    expect(deleteItem(FULL, "goals", "nope", T0)).toBe(FULL);
    expect(restoreItem(FULL, "goals", "g1", T0)).toBe(FULL);
  });

  it("the trip's and the loan's own deletes keep them too", () => {
    expect(restorable(deleteTrip(FULL, "t1", T0), T1).map((x) => x.key)).toEqual(["t1"]);
    expect(restorable(deleteLent(FULL, "l1", T0), T1).map((x) => x.key)).toEqual(["l1"]);
  });

  it("lists the latest deleted first", () => {
    const two = deleteItem(deleteItem(FULL, "goals", "g1", T0), "debts", "d1", T1);
    expect(restorable(two, T2).map((x) => x.key)).toEqual(["d1", "g1"]);
  });
});

describe("a bill's payments", () => {
  const paid = { ...FULL, transactions: [
    tx("nov", { recurringId: "r1", cycleDate: "2026-11-01" }), // settled a cycle
    tx("old", { recurringId: "r1" }), // from before cycles were stored: no cycleDate at all
    tx("own", { recurringId: "r1", cycleDate: null }), // linked, and counted for no cycle
    tx("more", { extraForRecurringId: "r1" }),
    tx("food", { description: "Food" }),
  ] } as LocalFinancials;
  const gone = deleteItem(paid, "recurring", "r1", T0);
  const links = (d: LocalFinancials) => d.transactions.map((t) => [t.id, t.recurringId, t.cycleDate, t.extraForRecurringId]);

  it("stay when it's deleted, detached", () => {
    expect(links(gone)).toEqual([["nov", undefined, null, undefined], ["old", undefined, null, undefined], ["own", undefined, null, undefined], ["more", undefined, undefined, undefined], ["food", undefined, undefined, undefined]]);
  });

  it("are its payments again when it's put back, so a paid cycle isn't asked for twice", () => {
    const back = restoreItem(gone, "recurring", "r1", T1);
    expect(links(back)).toEqual(links(paid));
    const NOV = at("2026-11-01T00:00:00.000Z");
    expect(isCycleConfirmed(RENT, NOV, gone.transactions)).toBe(false);
    expect(isCycleConfirmed(RENT, NOV, back.transactions)).toBe(true);
  });

  it("leave alone one linked to another bill since, or deleted for good", () => {
    const since = { ...gone, transactions: gone.transactions.map((t) => (t.id === "nov" ? { ...t, recurringId: "r2", cycleDate: "2026-11-05" } : t.id === "old" ? { ...t, deletedAt: T0.toISOString(), purgedAt: T0.toISOString() } : t)) };
    const back = restoreItem(since, "recurring", "r1", T1);
    expect(links(back).slice(0, 2)).toEqual([["nov", "r2", "2026-11-05", undefined], ["old", undefined, null, undefined]]);
  });

  it("follow it to another device", () => {
    const m = mergeFinancials(gone, restoreItem(gone, "recurring", "r1", T1), T2, seenOf(gone)).data;
    expect(ids(m, "recurring")).toEqual(["r1"]);
    expect(links(m)).toEqual(links(paid));
  });
});

describe("30 days", () => {
  const gone = deleteItem(FULL, "goals", "g1", T0);
  it("can be put back on day 30, and not after", () => {
    expect(restorable(gone, day(30)).length).toBe(1);
    expect(restorable(gone, day(30.01))).toEqual([]);
    expect(restoreItem(gone, "goals", "g1", day(31))).toBe(gone);
  });
  it("the copy goes then; with nothing to drop the list is the same one", () => {
    expect(unexpiredDeleted(gone.recentlyDeleted, day(31))).toBeUndefined();
    expect(unexpiredDeleted(gone.recentlyDeleted, day(5))).toBe(gone.recentlyDeleted);
    expect(unexpiredDeleted(undefined, T0)).toBeUndefined();
  });
  it("a merge drops it too, and the goal stays deleted", () => {
    const m = mergeFinancials(FULL, gone, day(31)).data;
    expect(m.recentlyDeleted).toBeUndefined();
    expect(ids(m, "goals")).toEqual(["g2"]);
  });
});

describe("Delete permanently", () => {
  const gone = deleteItem(FULL, "goals", "g1", T0);
  const forgotten = forgetItem(gone, "goals", "g1", T1);
  it("removes its details at once, and it can't be put back", () => {
    expect(JSON.stringify(forgotten)).not.toContain("Laptop");
    expect(restorable(forgotten, T1)).toEqual([]);
    expect(restoreItem(forgotten, "goals", "g1", T1)).toBe(forgotten);
  });
  it("removes them from a device that still keeps the copy", () => {
    for (const [a, b] of [[forgotten, gone], [gone, forgotten]]) expect(JSON.stringify(mergeFinancials(a, b, T2).data)).not.toContain("Laptop");
  });
});

describe("the rest of the account", () => {
  const gone = deleteItem(FULL, "goals", "g1", T0);

  it("Reset all data clears the kept ones, and another device's copy doesn't bring them back", () => {
    const reset = resetFinancials(gone, T1);
    expect(JSON.stringify(reset)).not.toContain("Laptop");
    for (const [a, b] of [[reset, gone], [gone, reset]]) expect(JSON.stringify(mergeFinancials(a, b, T2).data)).not.toContain("Laptop");
  });

  it("importing a file from before the deletion brings the goal back, and it isn't listed as deleted", () => {
    const out = restoreFromExport(gone, FULL, T1);
    expect(ids(out, "goals")).toEqual(["g1", "g2"]);
    expect(restorable(out, T1)).toEqual([]);
  });

  it("importing a file without it leaves it able to be put back", () => {
    const file = { ...FULL, goals: FULL.goals.filter((g) => g.id === "g2") } as LocalFinancials;
    const out = restoreFromExport(gone, file, T1);
    expect(ids(out, "goals")).toEqual(["g2"]);
    expect(restorable(out, T1).map((x) => x.key)).toEqual(["g1"]);
  });

  it("both devices' deletions are kept", () => {
    const m = mergeFinancials(gone, deleteItem(FULL, "debts", "d1", T1), T2, seenOf(FULL)).data;
    expect(restorable(m, T2).map((x) => x.key)).toEqual(["d1", "g1"]);
  });

  it("merging again changes nothing", () => {
    const m = mergeFinancials(gone, FULL, T1).data;
    expect(mergeFinancials(m, m, T1).data.recentlyDeleted).toEqual(m.recentlyDeleted);
  });

  it("schema 20: a copy at 19 moves up with nothing else changed; one at 21 is from newer code", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(21);
    expect(migrateFinancials({ ...FULL, schemaVersion: 19 })).toEqual({ ...FULL, schemaVersion: 21 });
    expect(isFromNewerVersion({ schemaVersion: 21 })).toBe(false);
    expect(isFromNewerVersion({ schemaVersion: 22 })).toBe(true);
    expect(unknownFieldsOf(gone)).not.toHaveProperty("recentlyDeleted");
  });
});
