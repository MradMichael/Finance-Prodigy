// Quick cash logging (owner, 23 Dec 2026; docs/plans/quick-cash.md). Home's "Log cash", the home-screen shortcut and
// the evening nudge open Log an entry for a cash entry today: a fresh form, Cash picked, the amount box focused.
// Nothing is saved until "+ Add entry".
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import InputPanel from "./InputPanel";
import FinancialDashboard from "./FinancialDashboard";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { LOG_CASH_EVENT } from "../lib/cashEntry";
import { DEFAULT_DATA, type LocalFinancials, type StoredCard } from "../lib/localData";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 11, 23, 19, 0), toFake: ["Date", "setTimeout"] }); Element.prototype.scrollIntoView = vi.fn(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const VISA: StoredCard = { id: "c1", type: "Visa", last4: "4821", label: "Visa •••• 4821" };
const base = { ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, cards: [VISA], transactions: [] } as LocalFinancials;
let latest: LocalFinancials;
function Harness({ signal, onOpened }: { signal: number; onOpened?: () => void }) {
  const [d, setD] = useState(base);
  latest = d;
  return <InputPanel financials={d} dashData={computeDashboard(d)} onChange={setD} onEdit={vi.fn()} onPay={vi.fn()} cashEntrySignal={signal} onCashEntryOpened={onOpened} />;
}
const value = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
const pressed = (name: RegExp) => screen.getAllByRole("button", { name }).some((b) => b.getAttribute("aria-pressed") === "true");

describe("the cash entry", () => {
  it("each ask clears the form, picks Cash, dates it today and focuses the amount, saving nothing", async () => {
    const v = render(<Harness signal={0} />);
    fireEvent.click(screen.getByRole("button", { name: /Card$/ }));
    fireEvent.change(document.getElementById("tx-amount")!, { target: { value: "12" } });
    fireEvent.change(document.getElementById("tx-desc")!, { target: { value: "Fuel" } });
    v.rerender(<Harness signal={1} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(pressed(/Cash$/)).toBe(true);
    expect(value("tx-amount")).toBe("");
    expect(value("tx-desc")).toBe("");
    expect((document.getElementById("tx-date")!.parentElement!.querySelector('input[type="date"]') as HTMLInputElement).value).toBe("2026-12-23");
    expect(document.activeElement?.id).toBe("tx-amount");
    expect(latest.transactions).toHaveLength(0);
  });

  it("asked before the form was on the page: it opens on Cash, and says it has opened", async () => {
    const opened = vi.fn();
    render(<Harness signal={1} onOpened={opened} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(pressed(/Cash$/)).toBe(true);
    expect(document.activeElement?.id).toBe("tx-amount");
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("nobody asked: opening My Finances doesn't open it", async () => {
    render(<Harness signal={0} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(document.activeElement?.id).not.toBe("tx-amount");
  });

  it("Home's \"+ Log cash\" asks for it", () => {
    const heard = vi.fn();
    window.addEventListener(LOG_CASH_EVENT, heard);
    render(<ThemeProvider><FinancialDashboard data={computeDashboard(base)} financials={base} onNavigate={vi.fn()} /></ThemeProvider>);
    fireEvent.click(screen.getByRole("button", { name: "+ Log cash" }));
    window.removeEventListener(LOG_CASH_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
