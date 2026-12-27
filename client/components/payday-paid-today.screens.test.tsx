// "I got paid today" in Setup (owner, 2026-12-17; docs/plans/payday-paid-today.md): a button under the payday field
// opens a confirm with the dates both cycles then run; saving starts today's month's cycle today. On the day a cycle
// already starts it says so instead; while the cycle before is closed the confirm says to reopen it. Wording is
// drafted for the owner's word (the PR lists it).
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import SetupScreen from "./screens/SetupScreen";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, PAYDAY_LOG_FROM_START, type LocalFinancials, type PeriodClose, type StoredTransaction } from "../lib/localData";
import { asCycleKey } from "../lib/period";

vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const ROUTER = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() };

afterEach(() => { vi.useRealTimers(); cleanup(); });
const at = (d: Date) => vi.useFakeTimers({ now: d, toFake: ["Date"] });

const log26 = [{ fromKey: PAYDAY_LOG_FROM_START, day: 26 }];
const base = (over: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 3200, cycleStartDay: 26, paydayLog: log26, transactions: [], ...over }) as LocalFinancials;
function renderSetup(data: LocalFinancials) {
  const onChange = vi.fn();
  render(<SetupScreen financials={data} dashData={computeDashboard(data)} onChange={onChange} />);
  return onChange;
}

describe("Setup: I got paid today", () => {
  it("paid early: the confirm gives both cycles' dates, and saving starts a cycle today", () => {
    at(new Date(2027, 0, 24, 12));
    const onChange = renderSetup(base());
    fireEvent.click(screen.getByRole("button", { name: "I got paid today" }));
    expect(screen.getByText(/Start a new cycle today/).textContent)
      .toBe("Start a new cycle today, 24/01/2027? The cycle before then runs 26 Dec – 23 Jan.");
    fireEvent.click(screen.getByRole("button", { name: "Start it, keep the 24th" }));
    const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
    expect(saved.paydayLog).toEqual([...log26, { fromKey: asCycleKey("2027-01"), day: 24 }]);
    expect(saved.cycleStartDay).toBe(24);
  });

  it("paid early again after a one-off: goes back to the usual payday, not the last one-off's day", () => {
    at(new Date(2027, 0, 24, 12));
    const onChange = renderSetup(base({ paydayLog: [...log26, { fromKey: asCycleKey("2026-12"), day: 18 }, { fromKey: asCycleKey("2027-01"), day: 26 }] }));
    fireEvent.click(screen.getByRole("button", { name: "I got paid today" }));
    fireEvent.click(screen.getByRole("button", { name: "Start it, back to the 26th" }));
    expect((onChange.mock.calls.at(-1)![0] as LocalFinancials).cycleStartDay).toBe(26);
  });

  it("Cancel closes the confirm and saves nothing", () => {
    at(new Date(2027, 0, 24, 12));
    const onChange = renderSetup(base());
    fireEvent.click(screen.getByRole("button", { name: "I got paid today" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText(/Start a new cycle today/)).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("on the day a cycle starts, says so and offers no button", () => {
    at(new Date(2027, 0, 26, 12));
    renderSetup(base());
    expect(screen.getByText("Your cycle already starts today.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "I got paid today" })).toBeNull();
  });

  it("calendar months (payday 1): no button and no line", () => {
    at(new Date(2027, 0, 24, 12));
    renderSetup(base({ cycleStartDay: 1, paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 1 }] }));
    expect(screen.queryByRole("button", { name: "I got paid today" })).toBeNull();
    expect(screen.queryByText("Your cycle already starts today.")).toBeNull();
  });

  it("while the cycle before is closed, the confirm says to reopen it and offers no Start", () => {
    at(new Date(2027, 0, 28, 12));
    const close = { id: "c1", cycleKey: asCycleKey("2026-12"), startDayAtClose: 26, rangeStart: "2026-12-26", rangeEnd: "2027-01-25", closedAt: "2027-01-27T08:00:00.000Z", accounts: [] } as unknown as PeriodClose;
    renderSetup(base({ periodCloses: [close] }));
    fireEvent.click(screen.getByRole("button", { name: "I got paid today" }));
    expect(screen.getByText(/is closed/).textContent).toBe("26 Dec – 25 Jan is closed. Reopen it first to start a cycle today.");
    expect(screen.queryByRole("button", { name: /^Start it/ })).toBeNull();
  });

  // Owner, 2026-12-20 ("Build, one-off first"; docs/plans/payday-gaps.md, fix 1).
  it("paid early on 15 Dec: one-off comes first, says both results, and keeps the payday field at the 26th", () => {
    at(new Date(2026, 11, 15, 12));
    const onChange = renderSetup(base());
    fireEvent.click(screen.getByRole("button", { name: "I got paid today" }));
    expect(screen.getByText(/^Back to the 26th/).textContent)
      .toBe("Back to the 26th next month: this cycle runs 15 Dec – 25 Jan.");
    expect(screen.getByText(/^Keep the 15th/).textContent)
      .toBe("Keep the 15th: this cycle runs 15 Dec – 14 Jan, and later paydays are the 15th.");
    const starts = screen.getAllByRole("button").filter((b) => b.textContent!.startsWith("Start it"));
    expect(starts.map((b) => b.textContent)).toEqual(["Start it, back to the 26th", "Start it, keep the 15th"]);
    fireEvent.click(starts[0]);
    const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
    expect(saved.paydayLog).toEqual([...log26, { fromKey: asCycleKey("2026-12"), day: 15 }, { fromKey: asCycleKey("2027-01"), day: 26 }]);
    expect(saved.cycleStartDay).toBe(26);
  });

  // Owner, 2026-12-20 (docs/plans/payday-gaps.md, fix 2): the day the salary came, up to 14 days back.
  it("logged on 19 Dec, paid on the 15th: the day picker moves the dates and names the entries that move", () => {
    at(new Date(2026, 11, 19, 12));
    const row = (id: string, date: string) =>
      ({ id, amount: 10, currency: "USD", bucket: "WANTS", description: id, date, createdAt: `${date}T12:00:00.000Z`, paymentMethod: "cash" }) as StoredTransaction;
    const onChange = renderSetup(base({ transactions: [row("a", "2026-12-14"), row("b", "2026-12-15"), row("c", "2026-12-18")] }));
    fireEvent.click(screen.getByRole("button", { name: "I got paid today" }));
    const picker = screen.getByLabelText("Paid on") as HTMLInputElement;
    expect([picker.value, picker.min, picker.max]).toEqual(["2026-12-19", "2026-12-05", "2026-12-19"]);
    fireEvent.change(picker, { target: { value: "2026-12-15" } });
    expect(screen.getByText(/Start a new cycle/).textContent)
      .toBe("Start a new cycle on 15/12/2026? The cycle before then runs 26 Nov – 14 Dec.");
    expect(screen.getByText(/^Back to the 26th/).textContent).toBe("Back to the 26th next month: this cycle runs 15 Dec – 25 Jan.");
    expect(screen.getByText(/already logged/).textContent).toBe("2 entries already logged move into this cycle.");
    fireEvent.click(screen.getByRole("button", { name: "Start it, back to the 26th" }));
    const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
    expect(saved.paydayLog).toEqual([...log26, { fromKey: asCycleKey("2026-12"), day: 15 }, { fromKey: asCycleKey("2027-01"), day: 26 }]);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).not.toContain("Start it, keep the 19th");
  });
});
