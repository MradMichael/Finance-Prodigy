// Setup's lines for a later payday on an older account (owner, 2026-12-20; docs/plans/payday-month-before.md, PR B).
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import SetupScreen from "./screens/SetupScreen";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, PAYDAY_LOG_FROM_START, type LocalFinancials, type StoredTransaction } from "../lib/localData";
import { asCycleKey } from "../lib/period";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));
afterEach(() => { vi.useRealTimers(); cleanup(); });
const row = (id: string, date: string) =>
  ({ id, amount: 10, currency: "USD", bucket: "WANTS", description: id, date, createdAt: `${date}T12:00:00.000Z`, paymentMethod: "cash" }) as StoredTransaction;

it("the 1st to the 26th on 19 Dec: Move payday ends this month on 25 Dec, and From this month starts it on 26 Nov", () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 19, 12), toFake: ["Date"] });
  const data = { ...DEFAULT_DATA, income: 2000, cycleStartDay: 1, paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 1 }],
    transactions: [row("n", "2026-11-20"), row("a", "2026-11-27"), row("b", "2026-11-29"), row("c", "2026-12-03")] } as LocalFinancials;
  const onChange = vi.fn();
  render(<SetupScreen financials={data} dashData={computeDashboard(data)} onChange={onChange} />);
  fireEvent.change(screen.getByLabelText(/Payday \(day of month\)/i), { target: { value: "26" } });
  const box = screen.getByText(/Move payday to the 26th\?/).parentElement!;
  expect(box.textContent).toMatch(/It applies from 26\/12\/2026\. The month before that runs 1 Dec – 25 Dec\./);
  expect(box.textContent).toMatch(/Or start this month on 26\/11\/2026: it then runs 26 Nov – 25 Dec, and the month before runs 1 Nov – 25 Nov\./);
  expect(box.textContent).toMatch(/2 entries already logged move into this month\./);
  fireEvent.click(screen.getByRole("button", { name: "From this month" }));
  const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
  expect(saved.paydayLog).toEqual([{ fromKey: PAYDAY_LOG_FROM_START, day: 1 }, { fromKey: asCycleKey("2026-12"), day: 26, before: true }]);
});
