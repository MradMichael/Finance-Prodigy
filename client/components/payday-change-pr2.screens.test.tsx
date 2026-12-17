// TODO 171, A, PR 2 (built on the reading the owner chose on 2026-12-12): where a payday change is said.
// - Setup's confirm says when the new day applies and what the period before it runs, and that past periods keep
//   their dates (it used to say every period re-slices). Saving writes the log entry, not only the setting.
// - While a change waits, Setup says so, and the range it names for now is the one in force.
// - The Overview note shows in the first period under a changed day, and no longer says history moved.
// - The word for a period ("month" or "cycle") is the one in force now, not the day chosen for later.
// Wording is drafted for the owner's word (the PR lists it).
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import SetupScreen from "./screens/SetupScreen";
import FinancialDashboard from "./FinancialDashboard";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, PAYDAY_LOG_FROM_START, type LocalFinancials } from "../lib/localData";
import { asCycleKey } from "../lib/period";

vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const ROUTER = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() };
afterEach(() => { vi.useRealTimers(); cleanup(); });
const at = (d: Date) => vi.useFakeTimers({ now: d, toFake: ["Date"] });

const log27 = [{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }];
const base = (over: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 3200, cycleStartDay: 27, paydayLog: log27, transactions: [], ...over }) as LocalFinancials;

function renderSetup(data: LocalFinancials) {
  const onChange = vi.fn();
  render(<SetupScreen financials={data} dashData={computeDashboard(data)} onChange={onChange} />);
  return onChange;
}
const field = () => screen.getByLabelText(/Payday \(day of month\)/i) as HTMLInputElement;

describe("PR 2: Setup's payday change", () => {
  it("the confirm says when it applies, what the period before runs, and that past periods keep their dates", () => {
    at(new Date(2026, 11, 12, 12));
    const onChange = renderSetup(base());
    fireEvent.change(field(), { target: { value: "1" } });
    const box = screen.getByText(/Move payday to the 1st\?/).parentElement!;
    expect(box.textContent).toMatch(/from 01\/01\/2027/);
    expect(box.textContent).toMatch(/runs 27 Nov – 31 Dec/); // PR 2 follow-up: this period runs on to the new payday
    expect(box.textContent).toMatch(/Past cycles keep their dates/);
    expect(box.textContent).not.toMatch(/re-slices/);
    fireEvent.click(screen.getByRole("button", { name: "Move payday" }));
    const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
    expect(saved.paydayLog).toEqual([...log27, { fromKey: asCycleKey("2026-12"), day: 0 }, { fromKey: asCycleKey("2027-01"), day: 1 }]);
    expect(saved.cycleStartDay).toBe(1);
  });

  it("while a change waits, Setup says so and names the range in force now", () => {
    at(new Date(2026, 11, 12, 12));
    renderSetup(base({ cycleStartDay: 1, paydayLog: [...log27, { fromKey: asCycleKey("2027-01"), day: 1 }] }));
    expect(screen.getByText(/Your payday moves to the 1st on 01\/01\/2027\. Until then it.s the 27th\./)).toBeTruthy();
    expect(screen.getByText(/27 Nov – 26 Dec/)).toBeTruthy();
  });

  it("shows no waiting change when there is none", () => {
    at(new Date(2026, 11, 12, 12));
    renderSetup(base());
    expect(screen.queryByText(/Your payday moves to/)).toBeNull();
  });
});

describe("PR 2: the Overview note", () => {
  const changed = () => base({ cycleStartDay: 27, paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 1 }, { fromKey: asCycleKey("2026-12"), day: 27 }] });
  const renderDash = (d: LocalFinancials) => render(<FinancialDashboard data={computeDashboard(d)} financials={d} />);
  const note = () => screen.queryByText(/Your budget cycle now runs/i);

  it("shows in the first period under the new day, without saying history moved", () => {
    at(new Date(2026, 11, 30, 12));
    renderDash(changed());
    const p = note()!.parentElement!;
    expect(p.textContent).toMatch(/27 Dec – 26 Jan/);
    expect(p.textContent).toMatch(/Past cycles keep their dates/);
    expect(p.textContent).not.toMatch(/history included/);
  });

  it("isn't shown before the change applies, or in the period after", () => {
    at(new Date(2026, 11, 12, 12));
    renderDash(changed());
    expect(note()).toBeNull();
    cleanup();
    at(new Date(2027, 0, 30, 12));
    renderDash(changed());
    expect(note()).toBeNull();
  });
});

describe("PR 2: the word for a period is the one in force now", () => {
  it("no screen names the period from the day chosen for later", () => {
    for (const f of ["screens/BudgetScreen.tsx", "screens/ProjectionsScreen.tsx", "screens/JourneyScreen.tsx"]) {
      expect(readFileSync(join(__dirname, f), "utf8")).not.toMatch(/periodNoun\(cycleStartDayOf\(/);
    }
  });
});
