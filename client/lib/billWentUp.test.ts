import { describe, it, expect } from "vitest";
import { billWentUp } from "./billWentUp";
import type { StoredRecurring, StoredTransaction } from "./localData";

const bill = { id: "r1", name: "Internet", emoji: "🌐", amount: 45, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-01-05", endDate: null, totalAmount: null, createdAt: "2026-01-01T00:00:00.000Z" } as StoredRecurring;
let n = 0;
const pay = (cycleDate: string | null | undefined, amount: number | null, extra: Partial<StoredTransaction> = {}): StoredTransaction =>
  ({ id: `t${n++}`, amount, currency: "USD", bucket: "NEEDS", description: "Internet", date: cycleDate ?? "2026-10-05", paymentMethod: "cash", recurringId: "r1", ...(cycleDate === undefined ? {} : { cycleDate }), createdAt: "2026-10-05T09:00:00.000Z", ...extra }) as StoredTransaction;

describe("billWentUp", () => {
  it("is the last two payments when the newest cost more", () => {
    expect(billWentUp(bill, [pay("2026-10-05", 45), pay("2026-11-05", 52)])).toEqual({ last: 52, before: 45, up: 7 });
  });
  it("is null when the newest cost the same or less", () => {
    expect(billWentUp(bill, [pay("2026-10-05", 45), pay("2026-11-05", 45)])).toBeNull();
    expect(billWentUp(bill, [pay("2026-10-05", 52), pay("2026-11-05", 45)])).toBeNull();
  });
  it("is null with fewer than two payments", () => {
    expect(billWentUp(bill, [])).toBeNull();
    expect(billWentUp(bill, [pay("2026-11-05", 52)])).toBeNull();
  });
  it("orders by the cycle paid, not by the order stored", () => {
    expect(billWentUp(bill, [pay("2026-11-05", 52), pay("2026-10-05", 45)])).toEqual({ last: 52, before: 45, up: 7 });
  });
  it("adds two entries for one cycle into one payment", () => {
    expect(billWentUp(bill, [pay("2026-10-05", 45), pay("2026-11-05", 40), pay("2026-11-05", 10)])).toEqual({ last: 50, before: 45, up: 5 });
  });
  it("uses the entry's date when it has no cycle date", () => {
    expect(billWentUp(bill, [pay(undefined, 45, { date: "2026-10-05" }), pay(undefined, 52, { date: "2026-11-05" })])).toEqual({ last: 52, before: 45, up: 7 });
  });
  it("skips detached, deleted, missing-amount, other-bill and other-currency entries", () => {
    const tx = [
      pay("2026-09-05", 45),
      pay(null, 99, { date: "2026-12-01" }),
      pay("2026-10-05", 99, { deletedAt: "2026-10-06T00:00:00.000Z" } as Partial<StoredTransaction>),
      pay("2026-10-20", null),
      pay("2026-11-01", 99, { recurringId: "other" }),
      pay("2026-11-02", 4_000_000, { currency: "LBP" }),
      pay("2026-11-05", 50),
    ];
    expect(billWentUp(bill, tx)).toEqual({ last: 50, before: 45, up: 5 });
  });
  it("ignores a rise under a cent", () => {
    expect(billWentUp(bill, [pay("2026-10-05", 45), pay("2026-11-05", 45.004)])).toBeNull();
  });
});
