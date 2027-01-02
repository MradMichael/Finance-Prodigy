// Projections beside the year plan (docs/plans/year-plan.md, part 8): with one, each date for the amount being tried has the
// plan's own beside it, and freed money follows the plan's order. Without one the screen is as it was. Made-up figures.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import ProjectionsScreen from "./ProjectionsScreen";
import { computeDashboard } from "../../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2027, 0, 2, 12)); });
afterEach(() => { vi.useRealTimers(); cleanup(); });

const made = "2026-01-01T00:00:00.000Z";
/** $3,000 a month: a card's $50 minimum and a $100 instalment to March. $600 a month goes past them with $2,250 of living money. */
const DATA = {
  ...DEFAULT_DATA, income: 3000, emergencyFundBalance: 300, emergencyFundOpeningBalance: 300, emergencyFundTargetMonths: 1,
  recurring: [{ id: "r1", name: "Phone", emoji: "•", amount: 100, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2027-01-01", endDate: "2027-03-31", totalAmount: null, createdAt: made }],
  debts: [{ id: "d1", name: "Card", balance: 900, openingBalance: 900, apr: 0, minPayment: 50, currency: "USD", createdAt: made }],
  goals: [["g1", "Trip", 1000], ["g2", "House", 90_000]].map(([id, name, targetAmount]) => ({ id, name, emoji: "•", targetAmount, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate: "2030-06-01", createdAt: made })),
} as unknown as LocalFinancials;
const show = (extra: Partial<LocalFinancials> = {}) => {
  const d = { ...DATA, ...extra } as LocalFinancials;
  render(<ProjectionsScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} />);
};
const plan = { living: 2250, order: [] };
const rows = () => screen.queryAllByText("Year plan").map((x) => x.parentElement!.textContent);

describe("with a year plan", () => {
  it("the safety net, the debts and each goal have its date, counted in months from today", () => {
    show({ yearPlan: plan });
    expect(rows()).toEqual(["Year planFeb 20272 months away", "Year planApr 20274 months away", "Year planMay 2027 (5 mo)", "Year planAfter the year shown"]);
  });

  it("where freed money goes is the plan's order, not a choice here", () => {
    show({ yearPlan: plan, freedMoneyTo: "none" });
    expect(screen.queryByLabelText("Freed money goes to")).toBeNull();
    expect(document.body.textContent).toContain("In your year plan, freed money follows its own order. In the plan below, it goes to your goals.");
  });
});

describe("without one", () => {
  it("no date of it, and the choice is there", () => {
    show();
    expect(rows()).toEqual([]);
    expect(screen.getByLabelText("Freed money goes to")).toBeTruthy();
  });
});
