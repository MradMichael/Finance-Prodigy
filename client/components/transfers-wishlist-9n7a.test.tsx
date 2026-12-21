// Currencies phase 7a (docs/plans/currencies-phase-7.md; owner, 21 Dec 2026: "Build everything till the end"): transfers
// and the wishlist take any of the person's currencies, not only USD and LBP. Red first against main at 089c82c (both
// toggles offered USD and LBP only; the amount limit read a third currency as dollars; the wishlist showed no dollar
// line for a euro item and counted an item with no rate as $0 without a word).
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import InputPanel from "./InputPanel";
import WishlistScreen from "./screens/WishlistScreen";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, migrateFinancials, addCurrency, type Currency, type LocalFinancials, type WishlistItem } from "../lib/localData";

const NOW = new Date(2026, 11, 21, 10); // 21 Dec 2026
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });

const base = (over: Partial<LocalFinancials> = {}) =>
  migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 3000, lbpRate: 89_500, cards: [], ...over });
const withEur = (d: LocalFinancials = base()) => addCurrency(d, "EUR", 0.92, NOW);
const toggle = (text: string) => screen.queryAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent?.trim() === text);
const type = (id: string, v: string) => fireEvent.change(document.getElementById(id)!, { target: { value: v } });

let latest: LocalFinancials;
function Panel({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  latest = d;
  return <InputPanel financials={d} dashData={computeDashboard(d)} onChange={setD} onEdit={vi.fn()} onPay={vi.fn()} />;
}
function openTransfer(initial: LocalFinancials) {
  render(<Panel initial={initial} />);
  fireEvent.click(screen.getByRole("button", { name: /Manage/ }));
  fireEvent.click(screen.getByRole("button", { name: /^.*Transfer/ }));
}
const side = (label: "From" | "To") => screen.getAllByText(label).find((el) => el.tagName === "P")!.parentElement!;
const go = () => screen.getByRole("button", { name: /Transfer$/ }) as HTMLButtonElement;

describe("Transfer between your own accounts", () => {
  it("offers euros once they're one of your currencies, and moves them as two euro legs with no lira rate", () => {
    openTransfer(withEur());
    fireEvent.click(toggle("€ EUR")!);
    type("new-transfer-amount", "300");
    fireEvent.click(within(side("To")).getByRole("button", { name: /Other$/ }));
    fireEvent.click(go());
    const legs = latest.transactions.filter((t) => t.bucket === "TRANSFER");
    expect(legs).toHaveLength(2);
    expect(legs.map((t) => t.amount ?? 0).sort((a, b) => a - b)).toEqual([-300, 300]);
    for (const t of legs) {
      expect(t.currency).toBe("EUR");
      expect(t.lbpRateAtEntry).toBeUndefined();
    }
  });

  it("the amount limit is $100,000,000 worth in the currency's own units, not 100,000,000 of them", () => {
    openTransfer(addCurrency(base(), "IRR", 42_000, NOW));
    fireEvent.click(toggle("IRR IRR")!);
    type("new-transfer-amount", "200000000"); // about $4,762
    fireEvent.click(within(side("To")).getByRole("button", { name: /Other$/ }));
    expect(go().disabled).toBe(false);
  });

  it("an account with only dollars and lira sees the same two choices as before", () => {
    openTransfer(base());
    expect(toggle("$ USD")).toBeTruthy();
    expect(toggle("L£ LBP")).toBeTruthy();
    expect(toggle("€ EUR")).toBeUndefined();
  });
});

const wish = (over: Partial<WishlistItem> = {}) =>
  ({ id: "w1", name: "Bag", emoji: "👜", price: 92, currency: "EUR" as Currency, priority: "medium", createdAt: "2026-12-20T08:00:00.000Z", updatedAt: "2026-12-20T08:00:00.000Z", ...over }) as WishlistItem;

let wished: LocalFinancials;
function Wishlist({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  wished = d;
  return <ThemeProvider><WishlistScreen financials={d} onChange={setD} /></ThemeProvider>;
}

describe("Wishlist", () => {
  it("offers euros once they're one of your currencies, and saves a euro item with no lira rate", () => {
    render(<Wishlist initial={withEur()} />);
    type("wish-name", "Bag");
    fireEvent.click(toggle("€ EUR")!);
    type("wish-price", "92");
    fireEvent.click(screen.getByRole("button", { name: /Add to wishlist/ }));
    expect(wished.wishlist?.[0]).toMatchObject({ name: "Bag", price: 92, currency: "EUR" });
    expect(wished.wishlist?.[0].lbpRateAtEntry).toBeUndefined();
  });

  it("a euro item shows what it is in dollars at today's rate, and the total counts it", () => {
    render(<Wishlist initial={{ ...withEur(), wishlist: [wish()] }} />);
    expect(screen.getByText("€92.00 · $100")).toBeTruthy();
    expect(screen.getByText("Wishlist total").parentElement!.textContent).toContain("$100");
  });

  it("an item in a currency with no rate is left out of the total and named", () => {
    render(<Wishlist initial={{ ...base(), wishlist: [wish({ id: "w2", name: "Lamp", price: 50, currency: "USD" as Currency }), wish()] }} />);
    expect(screen.getByText("Wishlist total").parentElement!.textContent).toContain("$50");
    expect(screen.getByText("Not counted, no rate for its currency yet: Bag (EUR).")).toBeTruthy();
  });

  it("an account with only dollars and lira sees the same two choices as before", () => {
    render(<Wishlist initial={base()} />);
    expect(toggle("$ USD")).toBeTruthy();
    expect(toggle("L£ LBP")).toBeTruthy();
    expect(toggle("€ EUR")).toBeUndefined();
  });
});
