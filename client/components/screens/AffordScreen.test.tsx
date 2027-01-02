// Can I afford it? (owner, 21 Dec 2026: "Build everything till the end"; plan docs/plans/can-i-afford-it.md).
// The figures are tested in lib/affordability.test.ts. Here: where the screen sits, what it says, and that it saves nothing.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import AffordScreen from "./AffordScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredDebt, type StoredRecurring, type StoredTransaction } from "../../lib/localData";
import { computeDashboard } from "../../lib/computeDashboard";
import { NAV } from "./shared";

let n = 0;
const tx = (o: Partial<StoredTransaction>): StoredTransaction =>
  ({ id: `a${n++}`, amount: 10, currency: "USD", bucket: "NEEDS", description: "x", date: "2026-11-02", paymentMethod: "cash", createdAt: "2026-11-02T10:00:00.000Z", ...o }) as StoredTransaction;

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-10T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const show = (extra: Partial<LocalFinancials> = {}) => {
  const d = { ...DEFAULT_DATA, income: 2000, transactions: [tx({ amount: 300, category: "groceries" })], ...extra } as LocalFinancials;
  const before = JSON.stringify(d);
  render(<ThemeProvider><AffordScreen financials={d} dashData={computeDashboard(d)} /></ThemeProvider>);
  return { d, before };
};
const typePrice = (v: string) => fireEvent.change(screen.getByLabelText("Price"), { target: { value: v } });
const answer = () => screen.queryByRole("region", { name: "Answer" });
const src = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");

describe("Can I afford it?", () => {
  it("is in the menu as \"Can I afford it?\", after Projections", () => {
    const keys = NAV.map((x) => x.key);
    expect(NAV.find((x) => x.key === "afford")?.label).toBe("Can I afford it?");
    expect(keys.indexOf("afford")).toBe(keys.indexOf("projections") + 1);
  });

  it("loads on first use and is preloaded with the others; the page shows it", () => {
    const lazy = src("app/screens.lazy.tsx");
    expect(lazy).toMatch(/export const AffordScreen = lazyScreen\(\(\) => import\("\.\.\/components\/screens\/AffordScreen"\)\);/);
    expect(lazy).toMatch(/const ALL = \[[^\]]*\bAffordScreen\b[^\]]*\]/);
    expect(src("app/screens.sync.tsx")).toMatch(/export \{ default as AffordScreen \} from "\.\.\/components\/screens\/AffordScreen";/);
    expect(src("app/page.tsx")).toMatch(/\{screen === "afford" +&& <AffordScreen financials=\{financials\} dashData=\{dashboardData\} \/>\}/);
  });

  it("shows no answer before a price is typed", () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "Can I afford it?" })).toBeTruthy();
    expect(answer()).toBeNull();
  });

  it("a price that fits this cycle says so, with what's left after it", () => {
    show();
    typePrice("100");
    expect(answer()!.textContent).toContain("Yes. It fits in what's left this cycle.");
    expect(answer()!.textContent).toContain("Left after it");
  });

  it("takes off a bill due 18 days ahead, before payday, not only the next 7 days (bills before payday)", () => {
    const rent: StoredRecurring = {
      id: "r1", name: "Rent", emoji: "R", amount: 1500, currency: "USD", frequency: "monthly", bucket: "NEEDS",
      startDate: "2026-11-28", endDate: null, totalAmount: null, createdAt: "2026-11-01T00:00:00.000Z",
    };
    show({ recurring: [rent] });
    typePrice("500");
    expect(answer()!.textContent).toContain("Not from this cycle. You'd need to save for it first.");
    expect(answer()!.textContent).toContain("Free this cycle, after the bills still due$200");
  });

  it("takes off every month a bill is unpaid, and says how many are overdue (docs/plans/every-unpaid-date.md)", () => {
    const rent: StoredRecurring = {
      id: "r1", name: "Rent", emoji: "R", amount: 300, currency: "USD", frequency: "monthly", bucket: "NEEDS",
      startDate: "2026-08-28", endDate: null, totalAmount: null, createdAt: "2026-08-01T00:00:00.000Z",
    };
    show({ recurring: [rent] });
    typePrice("600");
    expect(answer()!.textContent).toContain("Not from this cycle. You'd need to save for it first.");
    expect(answer()!.textContent).toContain("Free this cycle, after the bills still due$500"); // 2,000 - 300 - 4 x 300
    expect(answer()!.textContent).toContain("3 of these payments are overdue. Paid one already? Confirm it in Recurring and it comes off.");
  });

  it("takes off a debt's minimum payment still due, and says so in the line (docs/plans/debt-minimums-due.md)", () => {
    const debts: StoredDebt[] = [{ id: "d1", name: "Car loan", balance: 5000, openingBalance: 5000, apr: 8, minPayment: 200, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" }];
    show({ debts });
    typePrice("1600");
    expect(answer()!.textContent).toContain("Not from this cycle. You'd need to save for it first.");
    expect(answer()!.textContent).toContain("Free this cycle, after bills and debt payments still due$1,500"); // 2,000 - 300 - 200
  });

  it("a price past what's free says to save for it first, with the months it takes", () => {
    show();
    typePrice("5000");
    expect(answer()!.textContent).toContain("Not from this cycle. You'd need to save for it first.");
    expect(answer()!.textContent).toContain("Months of your savings to put it aside");
  });

  it("every month shows a year of it and its share of income", () => {
    show();
    typePrice("100");
    fireEvent.click(screen.getByRole("button", { name: "Every month" }));
    expect(answer()!.textContent).toContain("A year of it");
    expect(answer()!.textContent).toContain("$1,200");
    expect(answer()!.textContent).toContain("5%");
  });

  it("a lira price is checked in dollars at the current rate", () => {
    show({ lbpRate: 89500 });
    fireEvent.click(screen.getByRole("button", { name: "L£ LBP" }));
    typePrice("107400000"); // $1,200 a month
    fireEvent.click(screen.getByRole("button", { name: "Every month" }));
    expect(answer()!.textContent).toContain("$14,400");
  });

  it("with no income set, it asks for it in Setup and gives no answer", () => {
    show({ income: 0 });
    typePrice("100");
    expect(screen.getByText("Set your monthly income in Setup to check a price here.")).toBeTruthy();
    expect(answer()).toBeNull();
  });

  it("saves nothing: your data is the same after checking a price", () => {
    const { d, before } = show();
    typePrice("100");
    fireEvent.click(screen.getByRole("button", { name: "Every month" }));
    expect(JSON.stringify(d)).toBe(before);
  });
});

// docs/plans/year-plan.md, part 7
describe("with a year plan", () => {
  // $2,000 a month, $300 spent, $900 of living money, and $1,100 a month for a goal it doesn't fill within the year.
  const plan = { emergencyFundTargetMonths: 0, yearPlan: { living: 900, order: [] }, goals: [{ id: "g", name: "House", emoji: "•", targetAmount: 90_000, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate: "2040-01-01", createdAt: "2026-01-01T00:00:00.000Z" }] } as Partial<LocalFinancials>;

  it("one payment goes by what the plan leaves free this cycle", () => {
    show(plan);
    typePrice("100");
    expect(answer()!.textContent).toContain("Free this cycle, after what's still due and your year plan's savings$600");
    expect(answer()!.textContent).toContain("Yes. It fits in what's left this cycle.");
    typePrice("700");
    expect(answer()!.textContent).toContain("Not from this cycle. You'd need to save for it first.");
  });

  it("every month goes by the plan's average cycle", () => {
    show(plan);
    typePrice("100");
    fireEvent.click(screen.getByRole("button", { name: "Every month" }));
    expect(answer()!.textContent).toContain("Left over in an average cycle of your year plan$0");
    expect(answer()!.textContent).toContain("Only if you save less: $1,100 a month would become $1,000.");
  });
});
