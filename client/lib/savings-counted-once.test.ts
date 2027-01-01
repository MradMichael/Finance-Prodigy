// The savings line counts each saving once (docs/plans/savings-counted-once.md).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredRecurring, type StoredTransaction } from "./localData";

let n = 0;
const saved = (amount: number, date: string, o: Partial<StoredTransaction> = {}): StoredTransaction =>
  ({ id: `s${n++}`, amount, currency: "USD", bucket: "SAVINGS", description: "To savings", date, paymentMethod: "cash", createdAt: `${date}T10:00:00.000Z`, ...o }) as StoredTransaction;
const plan = (o: Partial<StoredRecurring> = {}): StoredRecurring =>
  ({ id: "r1", name: "Trip fund", amount: 100, currency: "USD", bucket: "SAVINGS", frequency: "monthly", startDate: "2026-12-28", createdAt: "2026-12-01T00:00:00.000Z", ...o }) as StoredRecurring;
/** $2,000 of income: a savings target of $400. Payday the 1st, December. */
const data = (transactions: StoredTransaction[], recurring: StoredRecurring[] = []) =>
  ({ ...DEFAULT_DATA, income: 2000, budgetRule: "50-30-20", lbpRate: 100_000, transactions, recurring }) as LocalFinancials;
const savings = (d: LocalFinancials) => computeDashboard(d).budgetPace.find((p) => p.bucket === "SAVINGS")!;
const on = (day: number) => vi.setSystemTime(new Date(2026, 11, day, 12));

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); on(10); });
afterEach(() => vi.useRealTimers());

describe("a one-time saving", () => {
  it("counts once, not every day: $200 of $400 is half, not 155%", () => {
    const p = savings(data([saved(200, "2026-12-03")]));
    expect(p.projectedPct).toBe(50);
    expect(p.message).toBe("50% of this month's savings target met so far.");
  });

  it("reads the same on every day of the cycle", () => {
    const d = data([saved(200, "2026-12-03")]);
    const messages = [4, 10, 20, 31].map((day) => { on(day); return savings(d).message; });
    expect(new Set(messages).size).toBe(1);
  });

  it("several count at what they add up to", () => {
    expect(savings(data([saved(100, "2026-12-02"), saved(60, "2026-12-09")])).projectedPct).toBe(40);
  });
});

describe("savings still due in Recurring", () => {
  it("are named, with what they bring it to", () => {
    const p = savings(data([saved(200, "2026-12-03")], [plan()]));
    expect(p.projectedPct).toBe(75);
    expect(p.message).toBe("50% of this month's savings target met so far, and 75% with the $100 of savings still due.");
  });

  it("before day 10 too", () => {
    on(4);
    expect(savings(data([], [plan()])).message).toBe("0% of this month's savings target met so far, and 25% with the $100 of savings still due.");
  });

  it("confirming one leaves the total as it was", () => {
    const paid = saved(100, "2026-12-08", { description: "Trip fund", recurringId: "r1", cycleDate: "2026-12-28" });
    const p = savings(data([saved(200, "2026-12-03"), paid], [plan()]));
    expect(p.projectedPct).toBe(75);
    expect(p.message).toBe("75% of this month's savings target met so far.");
  });

  it("a weekly one: each week still to come", () => {
    expect(savings(data([], [plan({ amount: 20, frequency: "weekly", startDate: "2026-12-14" })])).projectedPct).toBe(15); // 14, 21, 28
  });

  it("one missed in an earlier cycle isn't added", () => {
    expect(savings(data([saved(200, "2026-12-03")], [plan({ startDate: "2026-10-28" })])).message).toContain("with the $100 of savings still due.");
  });
});

it("the target already met stays as it was", () => {
  const p = savings(data([saved(400, "2026-12-03")], [plan()]));
  expect(p.status).toBe("ok");
  expect(p.message).toBe("Savings target already met this month.");
});
