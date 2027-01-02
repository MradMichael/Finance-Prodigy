// Plan D (owner, 2026-12-11): the daily spend page; reworked as a calendar (owner, 2026-12-14: "The day by day is awful
// not user friendly at all and I wanted to know the number of each day maybe be in squares"; mockup approved with
// "Build it"). Its sentences are drafted, waiting for the owner; the figures follow lib/dailySpend.ts (tested there and
// in lib/dailyCalendar.test.ts). Here: what the screen shows and what it saves.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import DailySpendScreen from "./DailySpendScreen";
import { computeDashboard } from "../../lib/computeDashboard";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../../lib/localData";
import { NAV } from "./shared";

let n = 0;
const tx = (o: Partial<StoredTransaction>): StoredTransaction =>
  ({ id: `s${n++}`, amount: 10, currency: "USD", bucket: "NEEDS", description: "x", date: "2026-11-01", paymentMethod: "cash", createdAt: "2026-11-01T10:00:00.000Z", ...o }) as StoredTransaction;

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-10T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const ROWS = [
  tx({ category: "groceries", amount: 14, date: "2026-10-28" }),
  tx({ category: "groceries", amount: 30, date: "2026-11-01" }),
  tx({ category: "education", amount: 500, date: "2026-11-02", description: "University fees" }),
  tx({ category: "transport", amount: 10, date: "2026-11-03", description: "Taxi" }),
];
const show = (extra: Partial<LocalFinancials> = {}) => {
  const onChange = vi.fn();
  const d = { ...DEFAULT_DATA, income: 3000, transactions: ROWS, plannedCategories: ["education"], ...extra } as LocalFinancials;
  render(<ThemeProvider><DailySpendScreen financials={d} onChange={onChange} /></ThemeProvider>);
  return onChange;
};
const calendar = () => screen.getByRole("list", { name: "Calendar" });
const details = () => screen.getByRole("region", { name: "Day details" });

describe("the daily spend screen, as a calendar", () => {
  it("is in the menu as \"Day by day\"", () => {
    expect(NAV.find((x) => x.key === "daily")?.label).toBe("Day by day");
  });

  it("names the period, with what you've spent so far and what's left per day", () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "Day by day" })).toBeTruthy();
    expect(screen.getByText("Nov 2026")).toBeTruthy();
    expect(screen.getByText("Spent so far").parentElement!.textContent).toContain("$540");
    expect(screen.getByText("Left per day").parentElement!.textContent).toContain("$89"); // ($2,400 - $540) / 21 days
  });

  it("takes off what's still to pay, and says what (docs/plans/left-per-day-bills.md)", () => {
    const rent = { id: "r1", name: "Rent", amount: 600, currency: "USD", bucket: "NEEDS", frequency: "monthly", startDate: "2026-11-28", createdAt: "2026-11-01T00:00:00.000Z" };
    const loan = { id: "d1", name: "Car loan", balance: 5000, openingBalance: 5000, apr: 8, minPayment: 420, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" };
    show({ recurring: [rent], debts: [loan] } as Partial<LocalFinancials>);
    const tile = screen.getByText("Left per day").parentElement!;
    expect(tile.textContent).toContain("$40"); // ($2,400 - $540 - $600 - $420) / 21 days
    expect(tile.textContent).toContain("After $600 of bills still due and $420 of debt payments.");
    expect(screen.queryByText(/are overdue/)).toBeNull();
  });

  it("with nothing to pay, adds no line under it", () => {
    show();
    expect(screen.getByText("Left per day").parentElement!.textContent).toBe("Left per day$89");
  });

  it("below zero because of a bill still due, says that and not \"Over budget\"; overdue ones are named", () => {
    const rent = { id: "r1", name: "Rent", amount: 1000, currency: "USD", bucket: "NEEDS", frequency: "monthly", startDate: "2026-09-28", createdAt: "2026-09-01T00:00:00.000Z" };
    show({ recurring: [rent] } as Partial<LocalFinancials>);
    const tile = screen.getByText("Left per day").parentElement!;
    expect(tile.textContent).toContain("What's still to pay goes past your budget");
    expect(tile.textContent).not.toContain("Over budget");
    expect(document.body.textContent).toContain("2 of these payments are overdue. Paid one already? Confirm it in Recurring and it comes off.");
  });

  it("has a square for every day of the period, each with what was spent that day", () => {
    show();
    const cal = calendar();
    expect(within(cal).getAllByRole("button")).toHaveLength(10); // 1 to 10 Nov; the days ahead can't be opened
    expect(within(cal).getAllByRole("listitem").filter((x) => x.getAttribute("data-iso"))).toHaveLength(30);
    expect(within(cal).getByRole("button", { name: "02/11/2026, $500, a planned payment" }).textContent).toContain("$500");
    expect(within(cal).getByRole("button", { name: "03/11/2026, $10" })).toBeTruthy();
    expect(within(cal).getByRole("button", { name: "04/11/2026, $0" })).toBeTruthy();
  });

  it("opens on today, and tapping a day shows its entries", () => {
    show();
    expect(details().textContent).toContain("10/11/2026");
    expect(details().textContent).toContain("Nothing spent this day.");
    fireEvent.click(within(calendar()).getByRole("button", { name: "02/11/2026, $500, a planned payment" }));
    expect(details().textContent).toContain("University fees");
    expect(details().textContent).toContain("$500.00");
    expect(details().textContent).toContain("planned");
    fireEvent.click(within(calendar()).getByRole("button", { name: "03/11/2026, $10" }));
    expect(details().textContent).toContain("Taxi");
    expect(details().textContent).toContain("$10.00");
  });

  it("a big day shows short in its square, in full when read out", () => {
    show({ transactions: [...ROWS, tx({ category: "groceries", amount: 1250, date: "2026-11-05" })] });
    expect(within(calendar()).getByRole("button", { name: "05/11/2026, $1,250" }).textContent).toContain("$1.3k");
  });

  it("the weekdays start on Monday", () => {
    show();
    expect(screen.getAllByTestId("weekday").map((x) => x.textContent)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  });

  it("lists the planned payments", () => {
    show();
    const list = screen.getByRole("list", { name: "Planned payments" });
    expect(list.textContent).toContain("University fees");
    expect(list.textContent).toContain("$500.00");
  });

  it("the charts and the long table are gone", () => {
    show();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Show planned payments in the bars" })).toBeNull();
  });

  it("the planned categories open from a button, and marking one saves it", () => {
    const onChange = show();
    expect(screen.queryByRole("checkbox", { name: "Rent / Mortgage" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Choose planned categories" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Rent / Mortgage" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].plannedCategories).toEqual(["education", "rent"]);
  });

  it("goes back a period: what was spent and the budget; it can't go past this one", () => {
    show();
    expect((screen.getByRole("button", { name: "Later month" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Earlier month" }));
    expect(screen.getByText("Oct 2026")).toBeTruthy();
    expect(screen.getByText("Spent").parentElement!.textContent).toContain("$14");
    expect(screen.getByText("Budget").parentElement!.textContent).toContain("$2,400");
    expect(within(calendar()).getAllByRole("button")).toHaveLength(31);
    expect(details().textContent).toContain("Tap a day to see what you spent.");
  });

  it("with no salary, says where to add it", () => {
    show({ income: 0 });
    expect(document.body.textContent).toContain("Add your salary in Setup");
  });

  it("says what isn't counted", () => {
    show();
    expect(document.body.textContent).toContain("Savings, income, transfers and debt payments aren't counted as spending here.");
  });
});

// docs/plans/year-plan.md, part 7
it("with a year plan, Left per day keeps back what the plan still puts away; earlier cycles keep their budget", () => {
  const goals = [{ id: "g", name: "House", emoji: "•", targetAmount: 90_000, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate: "2040-01-01", createdAt: "2026-01-01T00:00:00.000Z" }];
  const d = { ...DEFAULT_DATA, income: 3000, emergencyFundTargetMonths: 0, goals, transactions: ROWS, yearPlan: { living: 960, order: [] } } as unknown as LocalFinancials;
  render(<ThemeProvider><DailySpendScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} /></ThemeProvider>);
  // $960 of living money, $540 spent, 21 days left.
  expect(screen.getByText("Left per day").parentElement!.textContent).toBe("Left per day$20$2,040 is still for your year plan.");
  fireEvent.click(screen.getByRole("button", { name: "Earlier month" }));
  expect(screen.getByText("Budget").parentElement!.textContent).toBe("Budget$2,400");
});
