// Payday plan (owner, 22 Dec 2026: "Build Payday plan"; plan docs/plans/payday-plan.md).
// The figures are tested in lib/paydayPlan.test.ts. Here: when the card shows, what it says, and "Got it".
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import PaydayPlanCard, { PAYDAY_PLAN_KEY } from "./PaydayPlan";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, buildDebtPaymentTx, buildRecurringConfirmLog, type LocalFinancials, type StoredDebt, type StoredRecurring, type StoredTransaction } from "../../lib/localData";
import { computeDashboard } from "../../lib/computeDashboard";

const rent: StoredRecurring = {
  id: "r1", name: "Rent", emoji: "🏠", amount: 600, currency: "USD", frequency: "monthly", bucket: "NEEDS",
  startDate: "2026-11-05", endDate: null, totalAmount: null, createdAt: "2026-11-01T00:00:00.000Z",
};
const at = (iso: string) => { vi.setSystemTime(new Date(iso)); };
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const show = (extra: Partial<LocalFinancials> = {}) => {
  const d = { ...DEFAULT_DATA, income: 2000, recurring: [rent], ...extra } as LocalFinancials;
  return render(<ThemeProvider><PaydayPlanCard data={computeDashboard(d)} financials={d} /></ThemeProvider>);
};
const card = () => screen.queryByRole("region", { name: "Payday plan" });

describe("the Payday plan card", () => {
  it("shows on payday: salary, bills still due by name, still to save, left to spend and a day", () => {
    at("2026-12-01T10:00:00");
    show();
    const c = card()!;
    expect(c.textContent).toContain("Salary$2,000");
    expect(c.textContent).toContain("Bills still due");
    expect(c.textContent).toContain("Rent");
    expect(c.textContent).toContain("Still to save");
    expect(c.textContent).toContain("Left to spend");
    expect(c.textContent).toMatch(/\$[\d,]+ a day to spend/);
  });

  it("counts a bill due 19 days after payday, not only the next 7 days (bills before payday)", () => {
    at("2026-12-01T10:00:00");
    const internet: StoredRecurring = { ...rent, id: "r2", name: "Internet", amount: 40, startDate: "2026-12-20" };
    show({ recurring: [{ ...rent, startDate: "2026-12-05" }, internet] });
    const c = card()!;
    expect(c.textContent).toContain("Rent, Internet");
    expect(c.textContent).toContain("Bills still due");
    expect(c.textContent).toContain("-$640");
  });

  it("names a weekly bill once and says how many times it's due (docs/plans/laptop-test-small-fixes.md, 1)", () => {
    at("2026-12-01T10:00:00");
    const gym: StoredRecurring = { ...rent, id: "r4", name: "Gym", amount: 10, frequency: "weekly", startDate: "2026-12-03" };
    show({ recurring: [gym, { ...rent, startDate: "2026-12-05" }] });
    const c = card()!;
    expect(c.textContent).toContain("Gym (5 times), Rent"); // 3, 10, 17, 24 and 31 Dec
    expect(c.textContent).not.toContain("more");
    expect(c.textContent).toContain("-$650");
  });

  // docs/plans/every-unpaid-date.md
  it("a bill unpaid since September counts for each month, says how many are overdue, and where to confirm one that was paid", () => {
    at("2026-12-01T10:00:00");
    const unpaid = { ...rent, startDate: "2026-09-05" };
    show({ recurring: [unpaid] });
    const c = card()!;
    expect(c.textContent).toContain("Rent (4 times, 3 overdue)-$2,400"); // 5 Sep, 5 Oct, 5 Nov and 5 Dec
    expect(c.textContent).toContain("3 of these payments are overdue. Paid one already? Confirm it in Recurring and it comes off.");
    cleanup();
    const paid = ["2026-09-05", "2026-10-05"].map((day) => buildRecurringConfirmLog(unpaid, 89_500, new Date(`${day}T00:00:00.000Z`))!.tx);
    show({ recurring: [unpaid], transactions: paid });
    expect(card()!.textContent).toContain("Rent (2 times, 1 overdue)-$1,200");
    expect(card()!.textContent).not.toContain("Spent so far"); // both were paid in past cycles
    expect(card()!.textContent).not.toContain("Paid one already?");
  });

  it("with nothing overdue it says nothing about overdue payments", () => {
    at("2026-12-01T10:00:00");
    show({ recurring: [{ ...rent, startDate: "2026-12-05" }] });
    expect(card()!.textContent).not.toContain("overdue");
  });

  // docs/plans/debt-minimums-due.md
  const loan: StoredDebt = { id: "d1", name: "Car loan", balance: 5000, openingBalance: 5000, apr: 8, minPayment: 200, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" };
  const amountOf = (label: string) => Number(new RegExp(`${label}(-?)\\$([\\d,]+)`).exec(card()!.textContent!)![2].replace(/,/g, ""));

  it("takes a debt's minimum payment off what's left to spend, and names the debt", () => {
    at("2026-12-01T10:00:00");
    show();
    expect(card()!.textContent).not.toContain("Debt payments still due");
    const without = amountOf("Left to spend");
    cleanup();
    show({ debts: [loan] });
    expect(card()!.textContent).toContain("Debt payments still dueCar loan-$200");
    expect(amountOf("Left to spend")).toBe(without - 200);
  });

  it("counts that payment once when it's recorded: off the spending, no longer still due", () => {
    at("2026-12-01T10:00:00");
    show({ debts: [loan] });
    const before = amountOf("Left to spend");
    cleanup();
    show({ debts: [loan], transactions: [buildDebtPaymentTx(loan, 200, "NEEDS", 89_500, { date: "2026-12-01" })] });
    expect(card()!.textContent).not.toContain("Debt payments still due");
    expect(card()!.textContent).toContain("Spent so far-$200");
    expect(amountOf("Left to spend")).toBe(before);
  });

  // docs/plans/payday-plan-saved.md
  const saving = (amount: number): StoredTransaction => ({
    id: "s1", amount, currency: "USD", bucket: "SAVINGS", description: "Savings account", date: "2026-12-01", paymentMethod: "cash", createdAt: "2026-12-01T08:00:00.000Z",
  });

  it("money saved this cycle has its own row and isn't added back to what's left to spend", () => {
    at("2026-12-01T10:00:00");
    show();
    expect(card()!.textContent).not.toContain("Saved so far");
    expect(card()!.textContent).toContain("Still to save-$400");
    const before = amountOf("Left to spend");
    cleanup();
    show({ transactions: [saving(150)] });
    expect(card()!.textContent).toContain("Saved so far-$150");
    expect(card()!.textContent).toContain("Still to save-$250");
    expect(amountOf("Left to spend")).toBe(before);
  });

  // docs/plans/payday-plan-savings-bill.md
  it("a recurring Savings bill still due is set aside once, before and after it's paid", () => {
    at("2026-12-01T10:00:00");
    show();
    const without = amountOf("Left to spend");
    cleanup();
    const plan: StoredRecurring = { ...rent, id: "r5", name: "Savings plan", amount: 150, bucket: "SAVINGS", startDate: "2026-12-10" };
    show({ recurring: [rent, plan] });
    expect(card()!.textContent).toContain("Savings plan");
    expect(card()!.textContent).toContain("Still to save-$250");
    expect(amountOf("Left to spend")).toBe(without);
    cleanup();
    const paid = buildRecurringConfirmLog(plan, 89_500, new Date("2026-12-10T00:00:00.000Z"), new Date("2026-12-01T00:00:00.000Z"))!.tx;
    show({ recurring: [rent, plan], transactions: [paid] });
    expect(card()!.textContent).toContain("Saved so far-$150");
    expect(card()!.textContent).toContain("Still to save-$250");
    expect(amountOf("Left to spend")).toBe(without);
  });

  it("saving past the target comes off what's left to spend", () => {
    at("2026-12-01T10:00:00");
    show();
    const before = amountOf("Left to spend");
    cleanup();
    show({ transactions: [saving(500)] });
    expect(card()!.textContent).toContain("Still to save-$0");
    expect(amountOf("Left to spend")).toBe(before - 100);
  });

  it("isn't shown a week after payday", () => {
    at("2026-12-08T10:00:00");
    show();
    expect(card()).toBeNull();
  });

  it("isn't shown with no income set", () => {
    at("2026-12-01T10:00:00");
    show({ income: 0 });
    expect(card()).toBeNull();
  });

  it("\"Got it\" hides it for this cycle; the next payday shows it again", () => {
    at("2026-12-01T10:00:00");
    const v = show();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(card()).toBeNull();
    v.unmount();
    at("2026-12-03T10:00:00");
    show();
    expect(card()).toBeNull();
    cleanup();
    at("2027-01-01T10:00:00");
    show();
    expect(card()).not.toBeNull();
    expect(localStorage.getItem(PAYDAY_PLAN_KEY)).toBe("2026-12");
  });

  it("Home shows it", () => {
    const src = readFileSync(join(__dirname, "..", "FinancialDashboard.tsx"), "utf8");
    expect(src).toMatch(/\{financials && <PaydayPlanCard data=\{data\} financials=\{financials\} \/>\}/);
  });

  // Payday exchange plan (owner, 24 Dec 2026; docs/plans/payday-exchange.md).
  it("says how many dollars to change for the lira bills before payday", () => {
    at("2026-12-01T10:00:00");
    const generator: StoredRecurring = { ...rent, id: "r3", name: "Generator", amount: 4_500_000, currency: "LBP", startDate: "2026-12-10" };
    show({ recurring: [{ ...rent, startDate: "2026-12-05" }, generator], lbpRate: 89_500 } as Partial<LocalFinancials>);
    expect(card()!.textContent).toContain("Lira bills before payday come to L£4,500,000. Change about $51 at L£89,500.");
  });
});

// docs/plans/year-plan.md, part 7
it("with a year plan, still to save is the plan's own amount, and names where it goes", () => {
  at("2026-12-01T10:00:00");
  const goal = (id: string) => ({ id, name: id, emoji: "•", targetAmount: 300, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate: "2027-12-01", createdAt: "2026-11-01T00:00:00.000Z" });
  const goals = ["Trip", "Bike", "Gift", "Desk"].map(goal) as LocalFinancials["goals"];
  const d = { recurring: [{ ...rent, startDate: "2026-12-05" }], emergencyFundTargetMonths: 0, goals };
  show({ ...d, yearPlan: { living: 300, order: ["goal:Gift"] } });
  expect(card()!.textContent).toContain("Still to saveGift, Trip, Bike and 1 more-$1,100");
  expect(card()!.textContent).toContain("Left to spend$300");
  cleanup();
  show(d);
  expect(card()!.textContent).toContain("Still to save-$400");
});
