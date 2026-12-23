// Wishlist check (owner, 23 Dec 2026: "Continue with the improvements"; plan docs/plans/wishlist-check.md).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import WishlistScreen from "./WishlistScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type WishlistItem } from "../../lib/localData";
import { computeDashboard } from "../../lib/computeDashboard";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-10T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const wish = (o: Partial<WishlistItem>): WishlistItem =>
  ({ id: "w1", name: "Headphones", emoji: "🎧", price: 100, currency: "USD", priority: "medium", createdAt: "2026-11-01T09:00:00.000Z", ...o }) as WishlistItem;
const show = (wishlist: WishlistItem[], extra: Partial<LocalFinancials> = {}) => {
  const onChange = vi.fn();
  const d = { ...DEFAULT_DATA, income: 2000, wishlist, ...extra } as LocalFinancials;
  render(<ThemeProvider><WishlistScreen financials={d} onChange={onChange} dashData={computeDashboard(d)} /></ThemeProvider>);
  return onChange;
};
const button = () => screen.queryByRole("button", { name: "Can I afford it? Headphones" });

describe("Can I afford it? on a wishlist item", () => {
  it("an open item with a price has the button; tapping shows the answer and its figure", () => {
    const onChange = show([wish({})]);
    fireEvent.click(button()!);
    const a = screen.getByRole("status", { name: "Can I afford Headphones?" });
    expect(a.textContent).toContain("Yes. It fits in what's left this cycle.");
    expect(a.textContent).toContain("Left this cycle after it: $1,900");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("a price past what's free says to save first, with the months of savings", () => {
    show([wish({ price: 5000 })]);
    fireEvent.click(button()!);
    const a = screen.getByRole("status", { name: "Can I afford Headphones?" });
    expect(a.textContent).toContain("Not from this cycle. You'd need to save for it first.");
    expect(a.textContent).toMatch(/About \d+ months? of your savings/);
  });

  it("tapping again hides it", () => {
    show([wish({})]);
    fireEvent.click(button()!);
    fireEvent.click(button()!);
    expect(screen.queryByRole("status", { name: "Can I afford Headphones?" })).toBeNull();
  });

  it("no button on a bought item, one with no price, or with no income set", () => {
    show([wish({ boughtAt: "2026-11-05T00:00:00.000Z" })]);
    expect(button()).toBeNull();
    cleanup();
    show([wish({ price: null as unknown as number })]);
    expect(button()).toBeNull();
    cleanup();
    show([wish({})], { income: 0 });
    expect(button()).toBeNull();
  });
});
