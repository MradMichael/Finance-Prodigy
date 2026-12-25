// Payday plan (owner, 22 Dec 2026: "Build Payday plan"; plan docs/plans/payday-plan.md).
// The figures are tested in lib/paydayPlan.test.ts. Here: when the card shows, what it says, and "Got it".
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import PaydayPlanCard, { PAYDAY_PLAN_KEY } from "./PaydayPlan";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredRecurring } from "../../lib/localData";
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
