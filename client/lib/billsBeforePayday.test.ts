// Bills before payday (owner, 23 Dec 2026: "All three", fix 1 of the ESSA deep dive; plan
// docs/plans/bills-before-payday.md). Every bill still to pay before the next payday, not only the next 7 days.
import { describe, it, expect } from "vitest";
import { billsBeforePayday } from "./billsBeforePayday";
import { DEFAULT_DATA, type LocalFinancials, type StoredRecurring, type StoredTransaction } from "./localData";
import { storedDay } from "./calendarDay";

const bill = (o: Partial<StoredRecurring>): StoredRecurring => ({
  id: "r1", name: "Rent", emoji: "R", amount: 600, currency: "USD", frequency: "monthly", bucket: "NEEDS",
  startDate: "2026-12-05", endDate: null, totalAmount: null, createdAt: "2026-11-01T00:00:00.000Z", ...o,
});
const confirmed = (r: StoredRecurring, day: string, amount = r.amount ?? 0) =>
  ({ id: `c-${r.id}-${day}`, amount, currency: r.currency, bucket: r.bucket, description: r.name, date: day, cycleDate: day, recurringId: r.id, paymentMethod: "cash", createdAt: `${day}T09:00:00.000Z` }) as StoredTransaction;
const data = (recurring: StoredRecurring[], transactions: StoredTransaction[] = []) =>
  ({ ...DEFAULT_DATA, income: 2000, lbpRate: 89_500, recurring, transactions }) as LocalFinancials;
const rows = (d: LocalFinancials, today: string, endISO: string) =>
  billsBeforePayday(d, storedDay(today), endISO).map((b) => `${b.dueDate} ${b.name} ${b.amount}`);

describe("bills still to pay before payday", () => {
  it("counts a bill due 19 days ahead, which the 7-day Renewing soon list leaves out", () => {
    const d = data([bill({}), bill({ id: "r2", name: "Internet", amount: 40, startDate: "2026-12-20" })]);
    expect(rows(d, "2026-12-01", "2027-01-01")).toEqual(["2026-12-05 Rent 600", "2026-12-20 Internet 40"]);
  });

  it("counts every date of a weekly bill before payday, not only the next one", () => {
    const d = data([bill({ name: "Generator", amount: 25, frequency: "weekly", startDate: "2026-12-03" })]);
    expect(rows(d, "2026-12-01", "2027-01-01")).toEqual([
      "2026-12-03 Generator 25", "2026-12-10 Generator 25", "2026-12-17 Generator 25", "2026-12-24 Generator 25", "2026-12-31 Generator 25",
    ]);
  });

  it("leaves out a bill due on payday itself: it belongs to the next cycle", () => {
    const d = data([bill({ startDate: "2027-01-01" })]);
    expect(rows(d, "2026-12-01", "2027-01-01")).toEqual([]);
  });

  it("leaves out a date already confirmed, and counts the ones after it", () => {
    const r = bill({ name: "Gym", amount: 30, frequency: "weekly", startDate: "2026-12-03" });
    const d = data([r], [confirmed(r, "2026-12-03"), confirmed(r, "2026-12-10")]);
    expect(rows(d, "2026-12-01", "2026-12-25")).toEqual(["2026-12-17 Gym 30", "2026-12-24 Gym 30"]);
  });

  // docs/plans/every-unpaid-date.md
  it("an overdue bill counts at every unpaid day, then its dates before payday", () => {
    const d = data([bill({ startDate: "2026-09-05" })]);
    expect(rows(d, "2026-12-01", "2027-01-01")).toEqual([
      "2026-09-05 Rent 600", "2026-10-05 Rent 600", "2026-11-05 Rent 600", "2026-12-05 Rent 600",
    ]);
  });

  it("an overdue day confirmed out of order is left out, and the ones around it still count", () => {
    const r = bill({ startDate: "2026-09-05" });
    expect(rows(data([r], [confirmed(r, "2026-10-05")]), "2026-12-01", "2027-01-01")).toEqual([
      "2026-09-05 Rent 600", "2026-11-05 Rent 600", "2026-12-05 Rent 600",
    ]);
  });

  it("days before a bill's payments were confirmed at all (its cutover) aren't owed", () => {
    const d = data([bill({ startDate: "2026-01-05", confirmCutoverDate: "2026-11-01" })]);
    expect(rows(d, "2026-12-01", "2027-01-01")).toEqual(["2026-11-05 Rent 600", "2026-12-05 Rent 600"]);
  });

  it("a capped bill's unpaid days stop at the cap too", () => {
    const r = bill({ name: "Course", amount: 300, startDate: "2026-09-02", totalAmount: 700 });
    expect(rows(data([r]), "2026-12-01", "2027-01-01")).toEqual(["2026-09-02 Course 300", "2026-10-02 Course 300", "2026-11-02 Course 100"]);
    expect(rows(data([r], [confirmed(r, "2026-09-02")]), "2026-12-01", "2027-01-01")).toEqual(["2026-10-02 Course 300", "2026-11-02 Course 100"]);
  });

  it("a bill that ended with unpaid days still owes them, and nothing after", () => {
    const d = data([bill({ startDate: "2026-09-05", endDate: "2026-10-31" })]);
    expect(rows(d, "2026-12-01", "2027-01-01")).toEqual(["2026-09-05 Rent 600", "2026-10-05 Rent 600"]);
  });

  it("a bill with a total cap stops at the cap, the last payment only what's left", () => {
    const r = bill({ name: "Course", amount: 300, frequency: "weekly", startDate: "2026-12-02", totalAmount: 700 });
    expect(rows(data([r]), "2026-12-01", "2027-01-01")).toEqual(["2026-12-02 Course 300", "2026-12-09 Course 300", "2026-12-16 Course 100"]);
  });

  it("a bill that has ended, or has no amount, gives nothing", () => {
    const d = data([bill({ endDate: "2026-11-30", startDate: "2026-10-05" }), bill({ id: "r3", amount: null })]);
    // The first ended on 30 Nov; its unconfirmed October and November dates are Renewing soon's to show, as before.
    expect(rows(d, "2026-12-01", "2027-01-01").filter((x) => x.startsWith("2026-12"))).toEqual([]);
  });

  it("keeps each bill's own currency", () => {
    const d = data([bill({ name: "Water", amount: 1_500_000, currency: "LBP", startDate: "2026-12-15" })]);
    expect(billsBeforePayday(d, storedDay("2026-12-01"), "2027-01-01")).toEqual([
      { id: "r1", name: "Water", amount: 1_500_000, currency: "LBP", dueDate: "2026-12-15" },
    ]);
  });
});
