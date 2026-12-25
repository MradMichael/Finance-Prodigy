// Wishlist rows at 390 px (docs/plans/laptop-test-fixes.md, 3): an item's buttons take about 240 px in one row, which
// left a name such as "Headphones" too little room, so it ran into them. Below sm they go under the name, and a long name
// wraps at any width. jsdom has no layout, so the classes are read.
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import WishlistScreen from "./WishlistScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type WishlistItem } from "../../lib/localData";
import { computeDashboard } from "../../lib/computeDashboard";

afterEach(cleanup);

it("below sm the buttons go under the name, and a long name wraps", () => {
  const item = { id: "w1", name: "Headphones", emoji: "🎧", price: 100, currency: "USD", priority: "medium", createdAt: "2026-11-01T09:00:00.000Z" } as WishlistItem;
  const d = { ...DEFAULT_DATA, income: 2000, wishlist: [item] } as LocalFinancials;
  render(<ThemeProvider><WishlistScreen financials={d} onChange={vi.fn()} dashData={computeDashboard(d)} /></ThemeProvider>);
  const buttons = screen.getByRole("button", { name: "Can I afford it? Headphones" }).parentElement!;
  const row = buttons.parentElement!;
  expect([...row.classList]).toEqual(expect.arrayContaining(["flex-col", "sm:flex-row"]));
  expect([...buttons.classList]).toContain("flex-wrap");
  expect([...buttons.classList]).not.toContain("flex-shrink-0");
  const name = row.querySelector("p")!;
  expect(name.textContent).toContain("Headphones");
  expect([...name.classList]).toContain("[overflow-wrap:anywhere]");
});
