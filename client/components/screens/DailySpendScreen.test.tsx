// Plan D (owner, 2026-12-11): the daily spend page. Its sentences are drafted, waiting for the owner; the figures follow
// lib/dailySpend.ts (tested there). Here: what the screen shows and what it saves.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import DailySpendScreen from "./DailySpendScreen";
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
  tx({ category: "transport", amount: 10, date: "2026-11-03" }),
];
const show = (extra: Partial<LocalFinancials> = {}) => {
  const onChange = vi.fn();
  const d = { ...DEFAULT_DATA, income: 3000, transactions: ROWS, plannedCategories: ["education"], ...extra } as LocalFinancials;
  render(<ThemeProvider><DailySpendScreen financials={d} onChange={onChange} /></ThemeProvider>);
  return onChange;
};
const rowFor = (dayLabel: string) => screen.getByRole("rowheader", { name: dayLabel }).closest("tr")!;

describe("the daily spend screen", () => {
  it("is in the menu as \"Day by day\"", () => {
    expect(NAV.find((x) => x.key === "daily")?.label).toBe("Day by day");
  });

  it("names the period and gives the total line", () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "Day by day" })).toBeTruthy();
    expect(screen.getByText("Nov 2026")).toBeTruthy();
    expect(document.body.textContent).toContain("Day-to-day $40.00 + planned $500.00 = $540.00");
  });

  it("lists every day of the period, each figure readable without the chart", () => {
    show();
    const table = screen.getByRole("table", { name: "Every day" });
    expect(within(table).getAllByRole("row")).toHaveLength(31); // a header and 30 days
    expect(rowFor("03/11/2026").textContent).toContain("$10.00");
    expect(rowFor("02/11/2026").textContent).toContain("$500.00");
  });

  it("lists the planned payments under the chart", () => {
    show();
    const list = screen.getByRole("list", { name: "Planned payments" });
    expect(list.textContent).toContain("University fees");
    expect(list.textContent).toContain("$500.00");
  });

  it("the budget's pace by today", () => {
    show();
    expect(document.body.textContent).toContain("By today your budget's pace is $800. You've spent $540.");
  });

  it("the toggle puts planned payments in the bars, and the 7-day average with them", () => {
    show();
    expect(rowFor("03/11/2026").textContent).toContain("$7.71"); // (14 + 30 + 10) / 7
    fireEvent.click(screen.getByRole("checkbox", { name: "Show planned payments in the bars" }));
    expect(rowFor("03/11/2026").textContent).toContain("$79.14"); // (14 + 30 + 500 + 10) / 7
  });

  it("marking a category as planned saves it", () => {
    const onChange = show();
    fireEvent.click(screen.getByRole("checkbox", { name: "Rent / Mortgage" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].plannedCategories).toEqual(["education", "rent"]);
  });

  it("goes back a period; it can't go past this one", () => {
    show();
    expect((screen.getByRole("button", { name: "Later month" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Earlier month" }));
    expect(screen.getByText("Oct 2026")).toBeTruthy();
    expect(document.body.textContent).toContain("Day-to-day $14.00 + planned $0.00 = $14.00");
    expect((screen.getByRole("button", { name: "Later month" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("says what isn't counted", () => {
    show();
    expect(document.body.textContent).toContain("Savings, income, transfers and debt payments aren't counted here.");
  });
});
