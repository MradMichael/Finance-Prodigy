// Setup's "Change when your last cycle started" (owner, 2026-12-21; docs/plans/payday-last-cycle.md).
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import SetupScreen from "./screens/SetupScreen";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../lib/localData";
import { asCycleKey } from "../lib/period";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));
afterEach(() => { vi.useRealTimers(); cleanup(); });
const k = asCycleKey;
const row = (id: string, date: string) =>
  ({ id, amount: 10, currency: "USD", bucket: "WANTS", description: id, date, createdAt: `${date}T12:00:00.000Z`, paymentMethod: "cash" }) as StoredTransaction;
const log = [{ fromKey: k("1970-01"), day: 27 }, { fromKey: k("2026-12"), day: 18 }, { fromKey: k("2027-01"), day: 26 }];
const data = (extra: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 1165, cycleStartDay: 26, paydayLog: log, transactions: [row("a", "2026-11-26")], ...extra }) as LocalFinancials;

it("moves the owner's last cycle to 26 Nov, with the dates and entries first", () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 21, 12), toFake: ["Date"] });
  const onChange = vi.fn();
  render(<SetupScreen financials={data()} dashData={computeDashboard(data())} onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Change when your last cycle started" }));
  const picker = screen.getByLabelText("Your last cycle started on") as HTMLInputElement;
  expect(picker.value).toBe("2026-11-27");
  expect(picker.min).toBe("2026-11-13");
  expect(picker.max).toBe("2026-11-30");
  fireEvent.change(picker, { target: { value: "2026-11-26" } });
  expect(screen.getByText("It then runs 26 Nov – 17 Dec, and the cycle before runs 27 Oct – 25 Nov.")).toBeTruthy();
  expect(screen.getByText("1 entry already logged moves into it.")).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
  expect(saved.paydayLog).toEqual([log[0], { fromKey: k("2026-11"), day: 26 }, log[1], log[2]]);
});

it("says to reopen a closed cycle first", () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 21, 12), toFake: ["Date"] });
  const d = data({ periodCloses: [{ id: "c", cycleKey: k("2026-10"), closedAt: "2026-11-30T08:00:00.000Z" }] } as unknown as Partial<LocalFinancials>);
  render(<SetupScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Change when your last cycle started" }));
  expect(screen.getByText("27 Oct – 26 Nov is closed. Reopen it first to change when your last cycle started.")).toBeTruthy();
  expect(screen.queryByLabelText("Your last cycle started on")).toBeNull();
});
