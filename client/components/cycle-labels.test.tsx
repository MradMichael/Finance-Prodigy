// One name for a period on every screen (docs/plans/audit-small-problems.md, 4): the entries list and Budget's heading say
// cycle when the payday isn't the 1st, a currency's rate history goes by cycle as the lira's does, and a chart's axis writes
// all its cycles the same way and skips none.
import { it, expect, vi, beforeEach, afterEach, describe } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, cleanup, within } from "@testing-library/react";
import InputPanel from "./InputPanel";
import BudgetScreen from "./screens/BudgetScreen";
import CurrencyScreen from "./screens/CurrencyScreen";
import { computeDashboard } from "../lib/computeDashboard";
import { cycleTicks, asCycleKey, type Payday } from "../lib/period";
import { DEFAULT_DATA, addCurrency, migrateFinancials, setCurrencyRate, type LocalFinancials, type StoredTransaction } from "../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 27, 12, 0)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const coffee = { id: "t", amount: 4.5, currency: "USD", bucket: "WANTS", description: "Flat white", date: "2026-12-27", paymentMethod: "cash" } as StoredTransaction;
const base = (cycleStartDay: number) => ({ ...DEFAULT_DATA, income: 3000, cycleStartDay, transactions: [coffee] }) as LocalFinancials;

describe("the entries list and Budget's heading", () => {
  const panel = (d: LocalFinancials) => render(<InputPanel financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} onEdit={vi.fn()} onPay={vi.fn()} />);
  const budget = (d: LocalFinancials) => render(<BudgetScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} />);

  it("say cycle with the payday on the 26th", () => {
    panel(base(26));
    expect(screen.getByText("This cycle")).toBeTruthy();
    expect(screen.queryByText("This month")).toBeNull();
    cleanup();
    budget(base(26));
    expect(screen.getByText("This cycle vs target")).toBeTruthy();
  });

  it("say month with the payday on the 1st, as before", () => {
    panel(base(1));
    expect(screen.getByText("This month")).toBeTruthy();
    cleanup();
    budget(base(1));
    expect(screen.getByText("This month vs target")).toBeTruthy();
  });
});

it("a currency's rate history goes by cycle, as the lira's does", () => {
  let d = migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 3000, lbpRate: 89_500, cycleStartDay: 26 });
  d = addCurrency(d, "EUR", 0.92, new Date(2026, 9, 5, 10)); // in 26 Sep to 25 Oct
  d = setCurrencyRate(d, "EUR", 0.95, new Date(2026, 10, 25, 10)); // in 26 Oct to 25 Nov
  d = setCurrencyRate(d, "EUR", 0.94, new Date(2026, 10, 27, 10)); // in 26 Nov to 25 Dec
  render(<CurrencyScreen financials={d} onChange={vi.fn()} />);
  expect(within(screen.getByTestId("currency-trends")).getAllByTestId("rate-month").map((l) => l.firstElementChild!.textContent))
    .toEqual(["26 Nov – 25 Dec", "26 Oct – 25 Nov", "26 Sep – 25 Oct"]);
});

describe("a chart's axis", () => {
  const keys = [202610, 202611, 202612];
  const on1st: Payday = [{ fromKey: asCycleKey("1970-01"), day: 1 }];
  const moved: Payday = [{ fromKey: asCycleKey("1970-01"), day: 1 }, { fromKey: asCycleKey("2026-12"), day: 26 }];

  it("names months when every cycle is a calendar month", () => {
    expect(keys.map(cycleTicks(keys, 1))).toEqual(["Oct ’26", "Nov ’26", "Dec ’26"]);
    expect(keys.map(cycleTicks(keys, on1st))).toEqual(["Oct ’26", "Nov ’26", "Dec ’26"]);
  });

  it("gives every cycle its first day once one of them isn't, so the two kinds never mix", () => {
    expect(keys.map(cycleTicks(keys, moved))).toEqual(["1 Oct", "1 Nov", "26 Dec"]);
  });

  it("draws every cycle's label: a phone's width dropped one", () => {
    // jsdom lays nothing out, so this reads the two charts' axes.
    for (const file of ["overview/CashFlowChart.tsx", "screens/JourneyScreen.tsx"]) {
      const axis = readFileSync(join(__dirname, file), "utf8").split("\n").filter((l) => l.includes('<XAxis dataKey="ymKey"'));
      expect(axis).toHaveLength(1);
      expect(axis[0]).toContain("interval={0}");
    }
  });
});
