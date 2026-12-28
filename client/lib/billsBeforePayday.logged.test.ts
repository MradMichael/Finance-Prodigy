// Bills logged by hand (owner, 24 Dec 2026: "Continue the improvement"; fix 3 of the ESSA deep dive; plan
// docs/plans/hand-logged-bills.md). A bill paid and logged by hand, not through Confirm, is already in what you've
// spent this cycle, so the Payday plan and Can I afford it? must not count it again as still to pay. The row is the
// one the due reminder's "Already logged" finds (lib/alreadyLogged.ts).
import { describe, it, expect } from "vitest";
import { billsBeforePayday } from "./billsBeforePayday";
import { DEFAULT_DATA, type LocalFinancials, type StoredRecurring, type StoredTransaction } from "./localData";
import { storedDay } from "./calendarDay";

const bill = (o: Partial<StoredRecurring>): StoredRecurring => ({
  id: "r1", name: "Rent", emoji: "R", amount: 600, currency: "USD", frequency: "monthly", bucket: "NEEDS",
  startDate: "2026-12-05", endDate: null, totalAmount: null, createdAt: "2026-11-01T00:00:00.000Z", ...o,
});
const byHand = (id: string, description: string, amount: number, date: string, currency: "USD" | "LBP" = "USD") =>
  ({ id, amount, currency, bucket: "NEEDS", description, date, paymentMethod: "cash", createdAt: `${date}T09:00:00.000Z` }) as StoredTransaction;
const data = (recurring: StoredRecurring[], transactions: StoredTransaction[] = []) =>
  ({ ...DEFAULT_DATA, income: 2000, lbpRate: 89_500, recurring, transactions }) as LocalFinancials;
const rows = (d: LocalFinancials, today: string, endISO: string) =>
  billsBeforePayday(d, storedDay(today), endISO).map((b) => `${b.dueDate} ${b.name} ${b.amount}`);

describe("a bill already logged by hand", () => {
  it("isn't counted again as still to pay", () => {
    const d = data([bill({}), bill({ id: "r2", name: "Internet", amount: 40, startDate: "2026-12-20" })], [byHand("t1", "rent", 600, "2026-12-04")]);
    expect(rows(d, "2026-12-04", "2027-01-01")).toEqual(["2026-12-20 Internet 40"]);
  });

  it("covers its own date only: a weekly bill's later dates still count", () => {
    const d = data([bill({ name: "Generator", amount: 25, frequency: "weekly", startDate: "2026-12-03" })], [byHand("t1", "Generator", 25, "2026-12-10")]);
    expect(rows(d, "2026-12-01", "2026-12-25")).toEqual(["2026-12-03 Generator 25", "2026-12-17 Generator 25", "2026-12-24 Generator 25"]);
  });

  it("one entry is never used for two dates", () => {
    const d = data([bill({ name: "Generator", amount: 25, frequency: "weekly", startDate: "2026-12-03" })], [byHand("t1", "Generator", 25, "2026-12-06")]);
    expect(rows(d, "2026-12-01", "2026-12-14")).toEqual(["2026-12-10 Generator 25"]);
  });

  it("an entry with another name, another currency or a far-off amount doesn't count as the bill", () => {
    const d = data([bill({})], [byHand("t1", "Groceries", 600, "2026-12-05"), byHand("t2", "Rent", 600 * 89_500, "2026-12-05", "LBP"), byHand("t3", "Rent", 100, "2026-12-05")]);
    expect(rows(d, "2026-12-01", "2027-01-01")).toEqual(["2026-12-05 Rent 600"]);
  });

  it("an overdue bill logged by hand near its first unpaid day isn't counted for that day", () => {
    const d = data([bill({ startDate: "2026-11-05" })], [byHand("t1", "Rent", 600, "2026-11-07")]);
    expect(rows(d, "2026-12-01", "2027-01-01")).toEqual(["2026-12-05 Rent 600"]);
  });

  // docs/plans/every-unpaid-date.md
  it("each overdue day logged by hand is left out, and only those", () => {
    const d = data([bill({ startDate: "2026-09-05" })], [byHand("t1", "Rent", 600, "2026-09-06"), byHand("t2", "Rent", 600, "2026-11-04")]);
    expect(rows(d, "2026-12-01", "2027-01-01")).toEqual(["2026-10-05 Rent 600", "2026-12-05 Rent 600"]);
  });
});
