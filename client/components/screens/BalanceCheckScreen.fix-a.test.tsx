// 2.4.143, Fix A — the UI half (docs/plans/close-ended-cycle.md). The pure rule is in lib/period-close.fix-a.test.ts.
// What is here is what only the screen can answer: the button names the cycle that just ended and closes that one,
// it is gone once that cycle is closed and back after the next payday, and the dialog says until when it can be
// reopened.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import BalanceCheckScreen from "./BalanceCheckScreen";
import { computeDashboard } from "../../lib/computeDashboard";
import { DEFAULT_DATA, planClose, type LocalFinancials, type TrackedBalance } from "../../lib/localData";
import { asCycleKey, cycleCloseInstant } from "../../lib/period";

afterEach(() => { cleanup(); vi.useRealTimers(); });

const START_DAY = 27;
const NOW = new Date(2026, 11, 18, 20, 0); // inside 27 Nov - 26 Dec; 27 Oct - 26 Nov has ended

const TB = (over: Partial<TrackedBalance> = {}): TrackedBalance => ({
  id: "tb1", name: "Cash", paymentMethod: "cash",
  startingBalance: 300, startingDate: "2026-10-01", startingAt: "2026-10-01T09:00:00.000Z",
  currency: "USD", ...over,
});

function renderAt(now: Date, over: Partial<LocalFinancials> = {}) {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  const data = { ...DEFAULT_DATA, income: 3000, cycleStartDay: START_DAY, trackedBalances: [TB()], transactions: [], ...over } as LocalFinancials;
  const onChange = vi.fn();
  render(<BalanceCheckScreen financials={data} dashData={computeDashboard(data)} onChange={onChange} />);
  return { onChange, data };
}
const written = (onChange: ReturnType<typeof vi.fn>): LocalFinancials =>
  onChange.mock.calls[onChange.mock.calls.length - 1][0] as LocalFinancials;

describe("the close button names and closes the cycle that just ended", () => {
  it("on 18 Dec it reads Close 27 Oct – 26 Nov, and there is no Close this cycle", () => {
    renderAt(NOW);
    expect(screen.getByRole("button", { name: "Close 27 Oct – 26 Nov" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /close this cycle/i })).toBeNull();
  });

  it("closing writes that cycle, with the baseline at its end, which has passed", () => {
    const { onChange } = renderAt(NOW);
    fireEvent.click(screen.getByRole("button", { name: "Close 27 Oct – 26 Nov" }));
    fireEvent.change(screen.getByLabelText(/what Cash actually holds/i), { target: { value: "250" } });
    fireEvent.click(screen.getByRole("button", { name: /^close cycle$/i }));
    const out = written(onChange);
    expect(out.periodCloses![0].cycleKey).toBe("2026-10");
    expect(out.trackedBalances[0].startingAt).toBe(cycleCloseInstant(asCycleKey("2026-10"), START_DAY));
    expect(out.trackedBalances[0].startingAt! < NOW.toISOString()).toBe(true);
  });

  it("on a cycle's last day the button still offers the one before; the next morning it offers the new one", () => {
    renderAt(new Date(2026, 11, 26, 23, 30));
    expect(screen.getByRole("button", { name: "Close 27 Oct – 26 Nov" })).toBeTruthy();
    cleanup(); vi.useRealTimers();
    renderAt(new Date(2026, 11, 27, 0, 30));
    expect(screen.getByRole("button", { name: "Close 27 Nov – 26 Dec" })).toBeTruthy();
  });

  it("once that cycle is closed the button is gone, with Closed on and Reopen in its place", () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const base = { ...DEFAULT_DATA, income: 3000, cycleStartDay: START_DAY, trackedBalances: [TB()], transactions: [] } as LocalFinancials;
    const patch = planClose(base, asCycleKey("2026-10"), [{ tb: TB(), actual: 250, actualUSD: 250, expectedAtClose: 300 }], [], NOW)!;
    vi.useRealTimers();
    renderAt(NOW, patch);
    expect(screen.queryByRole("button", { name: /^Close \d/ })).toBeNull();
    expect(screen.getAllByText(/Closed on/).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Reopen" })).toBeTruthy();
  });

  it("is not offered to an account that started this cycle", () => {
    renderAt(NOW, { trackedBalances: [TB({ startingDate: "2026-12-01", startingAt: "2026-12-01T09:00:00.000Z" })] });
    expect(screen.queryByRole("button", { name: /^Close \d/ })).toBeNull();
  });

  it("the dialog says until when it can be reopened, by date", () => {
    renderAt(NOW);
    fireEvent.click(screen.getByRole("button", { name: "Close 27 Oct – 26 Nov" }));
    expect(screen.getByText(/You can reopen it until 26\/12\/2026\./)).toBeTruthy();
    expect(screen.queryByText(/while it is still current/)).toBeNull();
  });
});
