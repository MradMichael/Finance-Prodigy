// Money you lent (docs/plans/money-lent.md): synced like trips. Merged by key with tombstones before a device has a
// record of a last sync, and under the fingerprint rule after: a one-sided change is taken, a two-sided one keeps the
// later edit and is named ("the loan to": drafted). A reset clears loans; a deleted loan stays deleted; schema 19.
import { describe, it, expect } from "vitest";
import { DEFAULT_DATA, recordDeletion, resetFinancials, migrateFinancials, CURRENT_SCHEMA_VERSION, isFromNewerVersion, isEmptyFinancials, type LocalFinancials } from "./localData";
import { mergeFinancials } from "./syncMerge";
import { seenOf } from "./syncSeen";
import { clashSentence } from "./syncService";
import { addRepayment, type StoredLent } from "./lent";

const T0 = new Date("2026-12-21T12:00:00.000Z");
const loan = (id: string, person: string, updatedAt: string, extra: Partial<StoredLent> = {}): StoredLent =>
  ({ id, person, amount: 200, currency: "USD", date: "2026-12-01", repayments: [], createdAt: "2026-12-01T09:00:00.000Z", updatedAt, ...extra });
const d = (moneyLent: StoredLent[], extra: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, moneyLent, ...extra }) as LocalFinancials;
const RAMI = loan("l1", "Rami", "2026-12-01T09:00:00.000Z");
const repaid = (from: LocalFinancials, amount: number, when: string) => {
  const r = addRepayment(from, "l1", { amount, date: when.slice(0, 10) }, new Date(when));
  if (!r.ok) throw new Error(r.reason);
  return r.data;
};

describe("before a device has a record of a last sync", () => {
  it("both devices' loans are kept, from either side", () => {
    const here = d([RAMI]), there = d([loan("l2", "Maya", "2026-12-02T09:00:00.000Z")]);
    for (const m of [mergeFinancials(here, there, T0), mergeFinancials(there, here, T0)]) {
      expect((m.data.moneyLent ?? []).map((l) => l.person).sort()).toEqual(["Maya", "Rami"]);
    }
  });

  it("a deleted loan stays deleted", () => {
    const gone = d([], { deletedKeys: recordDeletion(d([RAMI]), "moneyLent", "l1", new Date("2026-12-10T00:00:00.000Z")) });
    expect(mergeFinancials(gone, d([RAMI]), T0).data.moneyLent ?? []).toEqual([]);
    expect(mergeFinancials(d([RAMI]), gone, T0).data.moneyLent ?? []).toEqual([]);
  });

  it("two copies without any loans get no empty list", () => {
    expect("moneyLent" in mergeFinancials({ ...DEFAULT_DATA } as LocalFinancials, { ...DEFAULT_DATA } as LocalFinancials, T0).data).toBe(false);
  });
});

describe("under the fingerprint rule", () => {
  const before = d([RAMI]);

  it("a repayment on one device only is taken, whichever side", () => {
    const after = repaid(before, 50, "2026-12-10T09:00:00.000Z");
    for (const [here, there] of [[after, before], [before, after]]) {
      const m = mergeFinancials(here, there, T0, seenOf(before));
      expect(m.data.moneyLent).toEqual(after.moneyLent);
      expect(m.clashes).toEqual([]);
    }
  });

  it("changed on both devices: the later edit is kept, and the loan is named", () => {
    const here = repaid(before, 50, "2026-12-10T09:00:00.000Z");
    const there = repaid(before, 20, "2026-12-11T09:00:00.000Z");
    const r = mergeFinancials(here, there, T0, seenOf(before));
    expect(r.data.moneyLent).toEqual(there.moneyLent);
    expect(r.clashes.map(clashSentence)).toEqual(['Both devices changed the loan to "Rami". Kept the later change.']);
  });

  it("a loan deleted on one device goes on both", () => {
    const gone = d([], { deletedKeys: recordDeletion(before, "moneyLent", "l1", new Date("2026-12-10T00:00:00.000Z")) });
    expect(mergeFinancials(before, gone, T0, seenOf(before)).data.moneyLent ?? []).toEqual([]);
  });
});

describe("storage", () => {
  it("a reset clears loans and records their deletion", () => {
    const r = resetFinancials(d([RAMI]), T0);
    expect(r.moneyLent ?? []).toEqual([]);
    expect(r.deletedKeys?.moneyLent?.map((t) => t.key)).toEqual(["l1"]);
  });

  it("an account holding only a loan isn't empty (nothing to lose would replace it)", () => {
    expect(isEmptyFinancials(d([RAMI]))).toBe(false);
    expect(isEmptyFinancials(d([]))).toBe(true);
  });

  it("schema 19: a copy at 18 moves up with nothing else changed; one at 20 is from newer code", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(19);
    const v18 = migrateFinancials({ ...DEFAULT_DATA, schemaVersion: 18 } as LocalFinancials);
    const again = migrateFinancials({ ...v18, schemaVersion: 18 });
    expect(again).toEqual({ ...v18, schemaVersion: 19 });
    expect(isFromNewerVersion({ schemaVersion: 19 })).toBe(false);
    expect(isFromNewerVersion({ schemaVersion: 20 })).toBe(true);
  });
});
