// The budget warning counts a bill once, not every day (docs/plans/bills-not-daily.md).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { DEFAULT_DATA, buildDebtPaymentTx, buildExtraPaymentTx, type LocalFinancials, type StoredDebt, type StoredRecurring, type StoredTransaction } from "./localData";

let n = 0;
const tx = (o: Partial<StoredTransaction>): StoredTransaction =>
  ({ id: `b${n++}`, amount: 100, currency: "USD", bucket: "NEEDS", description: "Groceries", category: "groceries", date: "2026-12-06", paymentMethod: "cash", createdAt: "2026-12-06T10:00:00.000Z", ...o }) as StoredTransaction;
const bill = (o: Partial<StoredRecurring> = {}): StoredRecurring =>
  ({ id: "r1", name: "Rent", amount: 600, currency: "USD", bucket: "NEEDS", frequency: "monthly", startDate: "2026-12-28", createdAt: "2026-12-01T00:00:00.000Z", ...o }) as StoredRecurring;
/** $2,000 of income: $1,000 for Needs, $600 for Wants. Payday the 1st, December. */
const data = (transactions: StoredTransaction[], o: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 2000, budgetRule: "50-30-20", lbpRate: 100_000, transactions, ...o }) as LocalFinancials;
const pace = (d: LocalFinancials, bucket: "NEEDS" | "WANTS" = "NEEDS") => computeDashboard(d).budgetPace.find((p) => p.bucket === bucket)!;
const alerts = (d: LocalFinancials) => computeDashboard(d).alerts.filter((a) => a.id.startsWith("budget-")).map((a) => a.message);
const on = (day: number) => vi.setSystemTime(new Date(2026, 11, day, 12));

const groceries = tx({});
const rentPaid = tx({ description: "Rent", category: undefined, amount: 600, date: "2026-12-03", recurringId: "r1", cycleDate: "2026-12-28" });

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); on(10); });
afterEach(() => vi.useRealTimers());

describe("rent paid early", () => {
  it("brings no warning on day 10: $310 of groceries and $600 of rent fit $1,000", () => {
    const d = data([rentPaid, groceries], { recurring: [bill()] });
    expect(pace(d).status).toBe("ok");
    expect(pace(d).projectedPct).toBe(91);
    expect(alerts(d)).toEqual([]);
  });

  it("brings none on the day it's paid either", () => {
    on(3);
    const d = data([rentPaid], { recurring: [bill()] });
    expect(pace(d).status).toBe("ok");
    expect(alerts(d)).toEqual([]);
  });

  it("gives the same forecast as rent still to pay", () => {
    const early = pace(data([rentPaid, groceries], { recurring: [bill()] }));
    const later = pace(data([groceries], { recurring: [bill()] }));
    expect(later.projectedPct).toBe(early.projectedPct);
    expect(later.status).toBe(early.status);
  });
});

describe("which entries are bills", () => {
  const once = (t: StoredTransaction, o: Partial<LocalFinancials> = {}) => pace(data([t, groceries], o)).projectedPct;

  it("typed by hand in a category paid by the month: rent, utilities, insurance, subscriptions, education", () => {
    for (const category of ["rent", "utilities", "insurance", "subscriptions", "education"]) {
      expect(once(tx({ description: "x", category, amount: 600, date: "2026-12-03" }))).toBe(91);
    }
  });

  it("typed by hand under a recurring bill's name, which then isn't due as well", () => {
    expect(once(tx({ description: " rent ", category: undefined, amount: 600, date: "2026-12-27" }), { recurring: [bill()] })).toBe(91);
  });

  it("typed by hand about once a month", () => {
    // Each earlier month spent its whole $1,000, so nothing is carried into December.
    const past = ["2026-09", "2026-10", "2026-11"].flatMap((m) => [
      tx({ description: "Generator", category: "other", amount: 600, date: `${m}-03` }),
      tx({ amount: 250, date: `${m}-05` }), tx({ amount: 150, date: `${m}-15` }),
    ]);
    const now = tx({ description: "Generator", category: "other", amount: 600, date: "2026-12-03" });
    expect(pace(data([...past, now, groceries])).projectedPct).toBe(91);
    expect(pace(data([...past, now, groceries], { billHintsSetAside: ["generator|USD"] })).projectedPct).toBe(217); // "Not a bill"
  });

  it("in a category marked as a planned payment", () => {
    const t = tx({ description: "x", category: "health", amount: 600, date: "2026-12-03" });
    expect(once(t)).toBe(217);
    expect(once(t, { plannedCategories: ["health"] })).toBe(91);
  });

  it("a debt payment, and an extra payment on a bill", () => {
    const loan: StoredDebt = { id: "d1", name: "Car loan", balance: 5000, openingBalance: 5000, apr: 8, minPayment: 200, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" };
    expect(once(buildDebtPaymentTx(loan, 600, "NEEDS", 100_000, { date: "2026-12-03" }), { debts: [loan] })).toBe(91);
    expect(once({ ...buildExtraPaymentTx(bill(), 600, 100_000), date: "2026-12-03" }, { recurring: [bill({ startDate: "2027-01-28" })] })).toBe(91);
  });

  it("day-to-day spending is still spread over the cycle", () => {
    const p = pace(data([tx({ amount: 400 })]));
    expect(p.status).toBe("watch");
    expect(p.message).toBe("40% of Needs budget spent and you're only 10 days in. At this rate, you'll exceed it by ~$240.");
  });
});

describe("bills still due", () => {
  it("are in the forecast once, and the warning names them", () => {
    const d = data([tx({ amount: 200 })], { recurring: [bill()] });
    expect(pace(d).message).toBe("20% of Needs budget spent and you're only 10 days in. At this rate, with $600 of bills still due, you'll exceed it by ~$220.");
  });

  it("count in their own bucket, a Savings bill in neither", () => {
    const d = data([groceries], { recurring: [bill({ id: "w", name: "Gym", bucket: "WANTS", amount: 90 }), bill({ id: "s", name: "Fund", bucket: "SAVINGS", amount: 500 })] });
    expect(pace(d).projectedPct).toBe(31);
    expect(pace(d, "WANTS").projectedPct).toBe(15);
  });

  it("in lira count at today's rate, and one paid by card counts once", () => {
    expect(pace(data([groceries], { recurring: [bill({ currency: "LBP", amount: 60_000_000 })] })).projectedPct).toBe(91);
    expect(pace(data([{ ...rentPaid, paymentMethod: "card" }, groceries], { recurring: [bill()] })).projectedPct).toBe(91);
  });

  it("one overdue from this cycle counts; the ones left from earlier cycles don't, so months never confirmed bring no warning", () => {
    expect(pace(data([groceries], { recurring: [bill({ startDate: "2026-12-08" })] })).projectedPct).toBe(91);
    const p = pace(data([groceries], { recurring: [bill({ startDate: "2026-03-28" })] }));
    expect(p.projectedPct).toBe(91);
    expect(p.status).toBe("ok");
  });

  it("a weekly bill: the paid week and the ones to come, each once", () => {
    const weekly = bill({ name: "Cleaner", amount: 50, frequency: "weekly", startDate: "2026-12-07" }); // 7, 14, 21, 28
    const paid = tx({ description: "Cleaner", category: undefined, amount: 50, date: "2026-12-07", recurringId: "r1", cycleDate: "2026-12-07" });
    expect(pace(data([paid], { recurring: [weekly] })).projectedPct).toBe(20);
  });
});

describe("before day 10", () => {
  beforeEach(() => on(4));

  it("warns when what's spent and the bills still due already fill the budget", () => {
    const d = data([tx({ amount: 60, date: "2026-12-02" })], { recurring: [bill({ amount: 950 })] });
    expect(pace(d).status).toBe("watch");
    expect(pace(d).message).toBe("6% of Needs budget spent, and the $950 of bills still due would use up the rest.");
  });

  it("says the same once that bill is paid early: over budget, not a forecast", () => {
    const d = data([tx({ amount: 60, date: "2026-12-02" }), { ...rentPaid, amount: 950 }], { recurring: [bill({ amount: 950 })] });
    expect(pace(d).status).toBe("over");
  });

  it("doesn't add a bill still due to a guess made from a few days", () => {
    const d = data([tx({ amount: 60, date: "2026-12-02" })], { recurring: [bill()] }); // 465 a cycle at this rate, + 600
    expect(pace(d).status).toBe("ok");
  });

  it("still flags day-to-day spending heading past the budget on its own", () => {
    const p = pace(data([tx({ amount: 200, date: "2026-12-02" })]));
    expect(p.status).toBe("watch");
    expect(p.message).toBe("20% of Needs budget spent already, this early in the month. Worth keeping an eye on.");
  });
});

it("a forecast that lands on the budget isn't a warning", () => {
  expect(pace(data([tx({ amount: 100 })], { recurring: [bill({ amount: 690 })] })).status).toBe("ok"); // 310 + 690 = 1,000
});
