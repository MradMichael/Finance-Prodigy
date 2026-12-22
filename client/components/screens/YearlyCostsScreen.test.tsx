// Yearly costs set aside (owner, 21 Dec 2026: "Build everything till the end"; plan docs/plans/yearly-set-aside.md).
// The figures are tested in lib/yearlyCosts.test.ts. Here: where the screen sits, what it shows, and the one write.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import YearlyCostsScreen from "./YearlyCostsScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredRecurring } from "../../lib/localData";
import { NAV } from "./shared";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-10T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const rec = (o: Partial<StoredRecurring>): StoredRecurring => ({
  id: "r1", name: "Car registration", emoji: "🚗", amount: 600, currency: "USD", frequency: "yearly",
  bucket: "NEEDS", startDate: "2026-03-15", endDate: null, totalAmount: null, createdAt: "2026-01-01T00:00:00.000Z", ...o,
});
const show = (extra: Partial<LocalFinancials> = {}) => {
  const onChange = vi.fn();
  const d = { ...DEFAULT_DATA, income: 2000, recurring: [rec({})], ...extra } as LocalFinancials;
  const view = render(<ThemeProvider><YearlyCostsScreen financials={d} onChange={onChange} /></ThemeProvider>);
  return { onChange, d, view };
};
const src = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");

describe("Yearly costs", () => {
  it("is in the menu as \"Yearly costs\", after Recurring", () => {
    const keys = NAV.map((x) => x.key);
    expect(NAV.find((x) => x.key === "yearly")?.label).toBe("Yearly costs");
    expect(keys.indexOf("yearly")).toBe(keys.indexOf("recurring") + 1);
  });

  it("loads on first use and is preloaded with the others; the page shows it", () => {
    const lazy = src("app/screens.lazy.tsx");
    expect(lazy).toMatch(/export const YearlyCostsScreen = lazyScreen\(\(\) => import\("\.\.\/components\/screens\/YearlyCostsScreen"\)\);/);
    expect(lazy).toMatch(/const ALL = \[[^\]]*\bYearlyCostsScreen\b[^\]]*\]/);
    expect(src("app/screens.sync.tsx")).toMatch(/export \{ default as YearlyCostsScreen \} from "\.\.\/components\/screens\/YearlyCostsScreen";/);
    expect(src("app/page.tsx")).toMatch(/\{screen === "yearly" +&& <YearlyCostsScreen financials=\{financials\} onChange=\{handleChange\} \/>\}/);
  });

  it("shows each bill with its due date, spread out and to be ready on time, and the monthly total", () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "Yearly costs" })).toBeTruthy();
    expect(screen.getByText("Put aside each month").parentElement!.textContent).toContain("$50");
    const row = within(screen.getByRole("list", { name: "Yearly costs" })).getByRole("listitem", { name: "Car registration" });
    expect(row.textContent).toContain("Yearly · due 15/03/2027, in 5 months");
    expect(row.textContent).toContain("Spread out$50 a month");
    expect(row.textContent).toContain("To be ready on time$120 a month");
  });

  it("\"Save for it as a goal\" writes one goal with the bill's name, amount, currency and next due date", () => {
    const { onChange, d } = show();
    fireEvent.click(screen.getByRole("button", { name: "Save for it as a goal" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    const saved = onChange.mock.calls[0][0] as LocalFinancials;
    expect(saved.goals).toHaveLength(d.goals.length + 1);
    expect(saved.goals.at(-1)).toMatchObject({ name: "Car registration", targetAmount: 600, currency: "USD", targetDate: "2027-03-15", openingAmount: 0 });
  });

  it("with its goal there, the row shows the goal's progress instead of the button", () => {
    const { onChange, view } = show();
    fireEvent.click(screen.getByRole("button", { name: "Save for it as a goal" }));
    const saved = onChange.mock.calls[0][0] as LocalFinancials;
    view.rerender(<ThemeProvider><YearlyCostsScreen financials={saved} onChange={onChange} /></ThemeProvider>);
    expect(screen.queryByRole("button", { name: "Save for it as a goal" })).toBeNull();
    expect(screen.getByRole("progressbar", { name: "Car registration saved" })).toBeTruthy();
    expect(screen.getByText("Saved $0 of $600 in its goal")).toBeTruthy();
  });

  it("with no such bills, says how to add one", () => {
    show({ recurring: [rec({ frequency: "monthly" })] });
    expect(screen.getByText("No bills that come every few months or once a year yet.")).toBeTruthy();
    expect(screen.queryByText("Put aside each month")).toBeNull();
  });
});
