// Year plan (owner, 2 Jan 2027; docs/plans/year-plan.md, part 4). The sums are tested in lib/yearPlan.test.ts and the sentences
// in lib/yearPlanWords.test.ts. Here: where the page sits, and what it shows. Made-up figures.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import YearPlanScreen from "./YearPlanScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { computeDashboard } from "../../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredDebt, type StoredGoal, type StoredRecurring } from "../../lib/localData";
import { SAFETY_NET, goalPot } from "../../lib/yearPlanWalk";
import { NAV } from "./shared";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2027-01-02T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const made = "2026-01-01T00:00:00.000Z";
const goal = (id: string, targetAmount: number, targetDate: string, o: Partial<StoredGoal> = {}): StoredGoal =>
  ({ id, name: id, emoji: "🎯", targetAmount, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate, createdAt: made, ...o });
const debt = (id: string, balance: number, minPayment: number): StoredDebt => ({ id, name: id, balance, openingBalance: balance, apr: 0, minPayment, currency: "USD", createdAt: made });
const bill = (id: string, amount: number, o: Partial<StoredRecurring> = {}): StoredRecurring =>
  ({ id, name: id, emoji: "🧾", amount, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2027-01-05", endDate: null, totalAmount: null, createdAt: made, ...o });
/** $2,000 a month; rent $500 and a laptop's $100 to April; a loan's minimum $100. */
const YEAR = {
  ...DEFAULT_DATA, income: 2000, emergencyFundTargetMonths: 0, recurring: [bill("Rent", 500), bill("Laptop", 100, { endDate: "2027-04-30" })],
  debts: [debt("Loan", 900, 100)], goals: [goal("Trip", 1500, "2027-08-10", { currentAmount: 300, openingAmount: 300 })],
} as LocalFinancials;
const show = (extra: Partial<LocalFinancials> = {}) => {
  const d = { ...YEAR, ...extra } as LocalFinancials;
  render(<ThemeProvider><YearPlanScreen financials={d} dashData={computeDashboard(d)} /></ThemeProvider>);
  return d;
};
const src = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");
const section = (name: string) => within(screen.getByRole("region", { name }));

describe("where it is", () => {
  it("in the menu as \"Year plan\", after Yearly costs", () => {
    const keys = NAV.map((x) => x.key);
    expect(NAV.find((x) => x.key === "yearplan")?.label).toBe("Year plan");
    expect(keys.indexOf("yearplan")).toBe(keys.indexOf("yearly") + 1);
  });

  it("loads on first use and is preloaded with the others; the page shows it", () => {
    const lazy = src("app/screens.lazy.tsx");
    expect(lazy).toMatch(/export const YearPlanScreen = lazyScreen\(\(\) => import\("\.\.\/components\/screens\/YearPlanScreen"\)\);/);
    expect(lazy).toMatch(/const ALL = \[[^\]]*\bYearPlanScreen\b[^\]]*\]/);
    expect(src("app/screens.sync.tsx")).toMatch(/export \{ default as YearPlanScreen \}/);
    expect(src("app/page.tsx")).toMatch(/\{screen === "yearplan" +&& <YearPlanScreen financials=\{financials\} dashData=\{dashboardData\}/);
  });
});

describe("the page", () => {
  // Living money is the Budget's $1,600 of Needs and Wants less $700 of fixed payments: $900. So $400 a cycle for the pots.
  it("says whether the year adds up", () => {
    show();
    expect(section("The year adds up").getByText("All 12 pay cycles are covered.")).toBeTruthy();
  });

  it("splits this cycle's pay, and the parts come to the pay", () => {
    show();
    const now = section("This cycle");
    expect(now.getByRole("heading", { level: 2 }).textContent).toBe("This cycle · Jan 2027");
    expect(now.getAllByRole("listitem").map((x) => x.textContent)).toEqual(["Fixed payments$700", "Savings and debts$400", "Living money$900"]);
  });

  it("lists the pots in order, with what goes in, what each holds and when it's ready", () => {
    show();
    const order = section("Where it goes, in order");
    const loan = order.getByRole("listitem", { name: "Loan" }), trip = order.getByRole("listitem", { name: "Trip" });
    expect(order.getAllByRole("listitem")).toEqual([loan, trip]);
    for (const text of ["1. Loan", "$900.00 owed", "$400 this cycle", "Paid off: Feb 2027"]) expect(loan.textContent).toContain(text);
    for (const text of ["2. Trip", "$300.00 of $1,500.00", "$0 this cycle", "Ready: May 2027"]) expect(trip.textContent).toContain(text);
    expect(within(trip).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("20");
  });

  it("opens a month to its figures, one at a time, and says which payment ends", () => {
    show();
    const months = section("Month by month");
    expect(months.getAllByRole("button")).toHaveLength(12);
    fireEvent.click(months.getByRole("button", { name: /^Apr 2027/ }));
    expect(months.getByRole("button", { name: /^Apr 2027/ }).getAttribute("aria-expanded")).toBe("true");
    expect(months.getByText("Laptop ends: $100 more each cycle from May 2027.")).toBeTruthy();
    fireEvent.click(months.getByRole("button", { name: /^Feb 2027/ }));
    expect(months.queryByText("Laptop ends: $100 more each cycle from May 2027.")).toBeNull();
    expect(months.getByText("Loan ends: $100 more each cycle from Mar 2027.")).toBeTruthy();
    const rows = months.getAllByRole("listitem").map((x) => x.textContent);
    expect(rows).toContain("Income$2,000");
    expect(rows).toContain("LoanPaid off$300");
    expect(rows).toContain("Trip$400 saved after it$100");
  });

  it("a cycle that can't pay its bills says by how much", () => {
    show({ recurring: [bill("Rent", 500), bill("Fees", 1500, { frequency: "yearly", startDate: "2027-03-10" })] });
    const months = section("Month by month");
    expect(months.getByRole("button", { name: /^Mar 2027/ }).textContent).toBe("Mar 2027$1,000 short");
    expect(section("The year doesn't add up yet").getByText("1 pay cycle is short of money.")).toBeTruthy();
  });

  it("names cycles by their days when payday is in the month", () => {
    show({ cycleStartDay: 26, paydayLog: [{ fromKey: "1970-01", day: 26 }] as LocalFinancials["paydayLog"] });
    expect(section("This cycle").getByRole("heading", { level: 2 }).textContent).toBe("This cycle · 26 Dec – 25 Jan");
    expect(screen.getByRole("listitem", { name: "Loan" }).textContent).toContain("Paid off: 26 Jan – 25 Feb");
  });

  it("shows a pot in its own currency, and says the totals are in dollars at today's rates", () => {
    show({ lbpRate: 100_000, goals: [goal("Gift", 90_000_000, "2027-09-01", { currency: "LBP" })] });
    expect(screen.getByRole("listitem", { name: "Gift" }).textContent).toContain("L£0 of L£90,000,000");
    expect(screen.getByText("Totals are in dollars, at today's rates.")).toBeTruthy();
  });

  it("says where the living money comes from, and follows the saved plan once there is one", () => {
    show();
    expect(screen.getByText(/^Living money is \$900 a cycle: your Budget/)).toBeTruthy();
    cleanup();
    show({ yearPlan: { living: 1000, order: [goalPot("Trip"), SAFETY_NET] } });
    expect(screen.queryByText(/^Living money is/)).toBeNull();
    expect(section("Where it goes, in order").getAllByRole("listitem")[0].textContent).toContain("1. Trip");
    expect(section("This cycle").getAllByRole("listitem")[2].textContent).toBe("Living money$1,000");
  });

  it("with no income, only says where to set it", () => {
    show({ income: 0 });
    expect(screen.getByText("Set your monthly income in Setup to see your year here.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Month by month" })).toBeNull();
  });

  it("with nothing to fill, says how to add something", () => {
    show({ goals: [], debts: [] });
    expect(screen.getByText("No goal, debt or safety net to fill right now. A goal you add shows up here.")).toBeTruthy();
  });
});
