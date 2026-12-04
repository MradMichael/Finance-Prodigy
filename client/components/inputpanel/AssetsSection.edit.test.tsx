// TODO 145: each asset's row in My Finances' Other Assets has "Edit", before "Remove"; a screen reader hears which asset
// ("Edit Car"). It opens that asset's sheet (the page's onEdit, as debts and goals do). A row whose value is missing says the
// line for a row with Edit (TODO 152's M2): "Amount missing: edit or remove".
import { it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import InputPanel from "../InputPanel";
import { computeDashboard } from "../../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredAsset } from "../../lib/localData";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const AT = "2026-11-20T09:00:00.000Z";
const CAR: StoredAsset = { id: "a1", name: "Car", value: 10000, currency: "USD", createdAt: AT };
const FLAT: StoredAsset = { id: "a2", name: "Flat", value: null, currency: "LBP", createdAt: AT };
const base = (assets: StoredAsset[]) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, cards: [], transactions: [], recurringModelNoticeSeen: true, assets }) as unknown as LocalFinancials;
const onEdit = vi.fn();

function Panel({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  return <InputPanel financials={d} dashData={computeDashboard(d)} onChange={setD} onEdit={onEdit} onPay={vi.fn()} />;
}
function assets(d: LocalFinancials) {
  onEdit.mockReset();
  render(<Panel initial={d} />);
  fireEvent.click(screen.getByRole("button", { name: /Manage/ }));
  fireEvent.click(screen.getByRole("button", { name: /Other Assets/ }));
}
const rowOf = (name: string) => screen.getAllByText(name)[0].closest<HTMLElement>("div.rounded-xl")!;

it("Edit, before Remove, named with the asset; it opens that asset's sheet", () => {
  assets(base([CAR, { ...FLAT, value: 900_000_000 }]));
  const row = rowOf("Car");
  expect(within(row).getAllByRole("button").map((b) => b.textContent)).toEqual(["Edit", "Remove"]);
  expect(within(row).getByRole("button", { name: "Edit Car" })).toBeTruthy();
  fireEvent.click(within(rowOf("Flat")).getByRole("button", { name: "Edit Flat" }));
  expect(onEdit.mock.calls).toEqual([["asset", "a2"]]);
});

// Found live at 1280 (axe, hovered): faded to 70% on hover, Edit's brass falls to 4.09:1 in Ledger and 3.29:1 in Ivory. As
// "+add" since TODO 133 (owner, session 66), it keeps its strength when hovered.
it("Edit keeps its strength when hovered: no hover fade", () => {
  assets(base([CAR]));
  expect(within(rowOf("Car")).getByRole("button", { name: "Edit Car" }).className).not.toMatch(/hover:opacity|opacity-/);
});

it("a value that's missing: \"Amount missing: edit or remove\", and Edit is there to fix it", () => {
  assets(base([FLAT]));
  const row = rowOf("Flat");
  expect(row.textContent).toContain("Amount missing: edit or remove");
  expect(row.textContent).not.toContain("add it again");
  expect(within(row).getByRole("button", { name: "Edit Flat" })).toBeTruthy();
});

it("Remove is as it was", () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  assets(base([CAR]));
  fireEvent.click(within(rowOf("Car")).getByRole("button", { name: "Remove" }));
  expect(screen.queryByText("Car")).toBeNull();
});
