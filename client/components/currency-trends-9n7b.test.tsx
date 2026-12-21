// Currencies phase 7b (docs/plans/currencies-phase-7.md; owner, 21 Dec 2026: "Build everything till the end"): the
// Currency screen shows rate history and a devaluation stress test for each currency added beyond USD and LBP. Red
// first against 7a (only LBP had either). The LBP sections are untouched; an account with only USD and LBP sees no
// change. Arithmetic pinned in lib/rateTrend.test.ts.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import CurrencyScreen from "./screens/CurrencyScreen";
import { DEFAULT_DATA, migrateFinancials, addCurrency, setCurrencyRate, type Currency, type LocalFinancials, type StoredAsset } from "../lib/localData";

const NOW = new Date(2026, 11, 21, 10); // 21 Dec 2026
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const base = (over: Partial<LocalFinancials> = {}) =>
  migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 3000, lbpRate: 89_500, ...over });
const asset = (id: string, value: number, currency: string): StoredAsset =>
  ({ id, name: id, value, currency: currency as Currency, createdAt: "2026-12-01T08:00:00.000Z" });

/** Euros added on 5 Oct at 0.92, then 0.95 (10 Nov), 0.97 (25 Nov) and 0.94 (3 Dec); dirhams added today at 3.6725. */
function withRates(d: LocalFinancials = base()): LocalFinancials {
  let x = addCurrency(d, "EUR", 0.92, new Date(2026, 9, 5, 10));
  x = setCurrencyRate(x, "EUR", 0.95, new Date(2026, 10, 10, 10));
  x = setCurrencyRate(x, "EUR", 0.97, new Date(2026, 10, 25, 10));
  x = setCurrencyRate(x, "EUR", 0.94, new Date(2026, 11, 3, 10));
  return addCurrency(x, "AED", 3.6725, NOW);
}
const show = (d: LocalFinancials) => render(<CurrencyScreen financials={d} onChange={vi.fn()} />);
const panel = () => screen.getByTestId("currency-trends");
const chip = (code: string) => within(screen.getByRole("group", { name: "Currency to look at" })).getByRole("button", { name: code });

describe("an account with only USD and LBP", () => {
  it("sees no new section and the same heading as before", () => {
    show(base());
    expect(screen.queryByTestId("currency-trends")).toBeNull();
    expect(screen.getByText("How much of your money moves in Lebanese Pounds, and what a further devaluation would mean for it.")).toBeTruthy();
  });
});

describe("with euros and dirhams added", () => {
  it("the heading speaks of each currency, not only Lebanese Pounds", () => {
    show(withRates());
    expect(screen.getByText("How much of your money moves in each of your currencies, and what a further devaluation would mean for it.")).toBeTruthy();
  });

  it("opens on the first added currency, with its rate history by month and the change against the month before", () => {
    show(withRates());
    expect(chip("EUR").getAttribute("aria-pressed")).toBe("true");
    const lines = within(panel()).getAllByTestId("rate-month").map((l) => l.textContent);
    expect(lines).toEqual(["Dec 20260.94 EUR per $1-3.1%", "Nov 20260.97 EUR per $1+5.4%", "Oct 20260.92 EUR per $1"]);
  });

  it("another chip shows that currency's history", () => {
    show(withRates());
    fireEvent.click(chip("AED"));
    expect(chip("AED").getAttribute("aria-pressed")).toBe("true");
    expect(within(panel()).getAllByTestId("rate-month").map((l) => l.textContent)).toEqual(["Dec 20263.6725 AED per $1"]);
  });

  it("the stress test: €920 is $979 at 0.94 today, and half that at twice the rate", () => {
    show(withRates(base({ assets: [asset("savings", 920, "EUR")] })));
    const p = panel();
    expect(within(p).getByText("Worth today").nextElementSibling!.textContent).toBe("$979");
    fireEvent.change(within(p).getByRole("slider", { name: "Hypothetical EUR exchange rate" }), { target: { value: "1.876" } });
    expect(within(p).getByText("Worth at this rate").nextElementSibling!.textContent).toBe("$490");
    expect(within(p).getByText("A loss of $488 in USD terms, with no change in your EUR balance itself.")).toBeTruthy();
  });

  it("nothing held in the chosen currency: no stress test, just the history", () => {
    show(withRates());
    expect(within(panel()).queryByRole("slider")).toBeNull();
  });
});
