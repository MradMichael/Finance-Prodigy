// TODO 155 (owner, 2026-12-10; D1 (b), D3 no, D4 yes), the screens. An achieved goal's Goals card said
// "$0.00/mo needed · {n} mo left · by {date}": the timeline row now holds one sentence, S1 "Achieved on DD/MM/YYYY",
// S2 "Achieved from the start" or S3 "Achieved", paused or not. My Finances' dates line says "· Achieved from the start"
// for S2 (its dated form is unchanged). Home is unchanged (D3). The printed report gives an achieved goal an "achieved"
// tag, as a paid-off debt has "paid off" (D4). The harness is goal-achievement.screens.test.tsx's.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import GoalsScreen from "./screens/GoalsScreen";
import InputPanel from "./InputPanel";
import FinancialDashboard from "./FinancialDashboard";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { buildReportHtml } from "../lib/printReport";
import { DEFAULT_DATA, type LocalFinancials, type StoredGoal, type StoredTransaction } from "../lib/localData";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));
beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 10, 9, 12, 0), toFake: ["Date"] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const goal = (o: Partial<StoredGoal>): StoredGoal => ({
  id: "g1", name: "Laptop", emoji: "L", targetAmount: 1200, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate: "2027-03-01",
  createdAt: "2026-05-01T09:00:00.000Z", ...o,
});
let n = 0;
const row = (goalId: string, date: string, amount: number, o: Partial<StoredTransaction> = {}): StoredTransaction => ({
  id: `c${++n}`, amount, currency: "USD", bucket: "SAVINGS", description: "Goal", date, goalId, createdAt: `${date}T09:00:00.000Z`, ...o,
}) as StoredTransaction;
const data = (goals: StoredGoal[], transactions: StoredTransaction[] = []) =>
  ({ ...DEFAULT_DATA, income: 3000, budgetRule: "50-30-20", goals, transactions }) as LocalFinancials;
const text = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ");

function goalsCard(d: LocalFinancials, name: string) {
  render(<ThemeProvider><GoalsScreen dashData={computeDashboard(d)} financials={d} onChange={vi.fn()} onEdit={vi.fn()} /></ThemeProvider>);
  return screen.getByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").includes(name) && el.className.includes("font-medium")).closest("div.rounded-2xl") as HTMLElement;
}
async function myFinancesRow(d: LocalFinancials, name: string) {
  render(<InputPanel financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} onEdit={vi.fn()} onPay={vi.fn()} />);
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
  await user.click(screen.getByRole("button", { name: /Manage/ }));
  await user.click(screen.getByRole("button", { name: /Goals/ }));
  return screen.getByText((_, el) => el?.tagName === "SPAN" && el.className.includes("truncate") && (el.textContent ?? "").endsWith(name)).closest("div.rounded-xl") as HTMLElement;
}
function overviewCard(d: LocalFinancials, name: string) {
  render(<FinancialDashboard data={computeDashboard(d)} financials={d} />);
  return screen.getByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").endsWith(name)).closest("div.rounded-xl") as HTMLElement;
}
const reportRow = (d: LocalFinancials, name: string) =>
  buildReportHtml("Quartz Runner", d, computeDashboard(d)).replace(/\s+/g, " ").match(new RegExp(`<tr> <td>[^<]*${name}.*?</tr>`))?.[0] ?? "";

const DATED = data([goal({ name: "Phone", targetAmount: 600, openingAmount: 400 })], [row("g1", "2026-09-28", 200, { createdAt: "2026-10-02T09:00:00.000Z" })]);
const FROM_START = data([goal({ name: "Car fund", targetAmount: 1200, openingAmount: 1300 })]);
const UNDATED = data([goal({ name: "Old jar", targetAmount: 500, currentAmount: 600, openingAmount: undefined })]);
const PAUSED = data([goal({ name: "Wedding gift", targetAmount: 300, openingAmount: 300, pausedAt: "2026-10-01T09:00:00.000Z" })]);
const SHORT = data([goal({ name: "Laptop", targetAmount: 1200, openingAmount: 300 })]);
const BY = "by 01/03/2027"; // the target date, as the card shows it
const NO_SCHEDULE = (t: string) => { expect(t).not.toMatch(/\/mo needed/); expect(t).not.toMatch(/mo left/); expect(t).not.toContain(BY); };

describe("the Goals card: one sentence in place of the schedule", () => {
  it("S1: an entry dates it", () => {
    const t = text(goalsCard(DATED, "Phone"));
    expect(t).toContain("Achieved on 28/09/2026");
    NO_SCHEDULE(t);
  });
  it("S2: met by its opening, no date stored", () => {
    const t = text(goalsCard(FROM_START, "Car fund"));
    expect(t).toContain("Achieved from the start");
    NO_SCHEDULE(t);
  });
  it("S3: from before openings, no date", () => {
    const t = text(goalsCard(UNDATED, "Old jar"));
    expect(t).toMatch(/Achieved(?! on| from)/);
    NO_SCHEDULE(t);
  });
  it("D1 (b): met by its opening with a date stored: that date", () => {
    const t = text(goalsCard(data([goal({ name: "Bike", targetAmount: 1200, openingAmount: 1300, achievedAt: "2026-10-02" })]), "Bike"));
    expect(t).toContain("Achieved on 02/10/2026");
    NO_SCHEDULE(t);
  });
  it("paused and achieved: the sentence too", () => {
    const t = text(goalsCard(PAUSED, "Wedding gift"));
    expect(t).toContain("Achieved from the start");
    NO_SCHEDULE(t);
  });
  it("not achieved: the schedule, as today (pin)", () => {
    const t = text(goalsCard(SHORT, "Laptop"));
    expect(t).toMatch(/\/mo needed/);
    expect(t).toMatch(/mo left/);
    expect(t).toContain(BY);
    expect(t).not.toMatch(/Achieved (on|from)/);
  });
  it("at its target with an entry left out: what to fix, as today (pin)", () => {
    const d = data([goal({ name: "Laptop", targetAmount: 100, openingAmount: 100 })], [row("g1", "2026-10-01", null as unknown as number, { description: "Top-up" })]);
    const t = text(goalsCard(d, "Laptop"));
    expect(t).toContain("Fix it to confirm this goal.");
    expect(t).not.toMatch(/Achieved (on|from)/);
  });
});

describe("My Finances' dates line", () => {
  it("S2: '· Achieved from the start'", async () => {
    expect(text(await myFinancesRow(FROM_START, "Car fund"))).toContain("· Achieved from the start");
  });
  it("dated: 'Achieved 28/09/2026', as today (pin)", async () => {
    const t = text(await myFinancesRow(DATED, "Phone"));
    expect(t).toContain("Achieved 28/09/2026");
    expect(t).not.toContain("from the start");
  });
  it("from before openings, no date: the chip alone, as today (pin)", async () => {
    expect(text(await myFinancesRow(UNDATED, "Old jar"))).not.toContain("from the start");
  });
});

describe("Home (D3: unchanged)", () => {
  it("an achieved goal has no monthly line (pin)", () => {
    expect(text(overviewCard(FROM_START, "Car fund"))).not.toMatch(/\/mo/);
  });
});

describe("the printed report (D4): an 'achieved' tag, as 'paid off'", () => {
  it("an achieved goal's row has it", () => {
    expect(reportRow(DATED, "Phone")).toContain('<span class="tag">achieved</span>');
    expect(reportRow(FROM_START, "Car fund")).toContain('<span class="tag">achieved</span>');
  });
  it("paused and achieved: both tags", () => {
    const r = reportRow(PAUSED, "Wedding gift");
    expect(r).toContain('<span class="tag">paused</span>');
    expect(r).toContain('<span class="tag">achieved</span>');
  });
  it("not achieved: no tag (pin)", () => {
    expect(reportRow(SHORT, "Laptop")).not.toContain('<span class="tag">achieved</span>');
  });
});
