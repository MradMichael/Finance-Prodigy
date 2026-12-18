// A comma typed as the decimal mark in the other-currency rate box (owner, 18 Dec 2026: "Fix the comma bug now";
// plan docs/plans/decimal-comma.md). "0,92" was read as 92.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import CurrencyScreen from "./screens/CurrencyScreen";
import { DEFAULT_DATA, migrateFinancials, type LocalFinancials } from "../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 18, 10)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("adds EUR at 0.92 from a rate typed as \"0,92\"", () => {
  const onChange = vi.fn();
  render(<CurrencyScreen financials={migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 3000, lbpRate: 89_500 })} onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "+ Add a currency" }));
  fireEvent.change(screen.getByLabelText("Currency code"), { target: { value: "EUR" } });
  fireEvent.change(screen.getByLabelText("Today's rate"), { target: { value: "0,92" } });
  expect(screen.getByText("1 USD = 0.92 EUR · 1 EUR = 1.087 USD")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add EUR" }));
  const saved = onChange.mock.calls.at(-1)?.[0] as LocalFinancials;
  expect(saved.rates?.EUR?.live).toBe(0.92);
});
