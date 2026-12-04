// TODO 145 (owner-decided 2026-12-01: E1 (a), an edit overwrites the value; E2, the line under Value; E4, the currency not
// editable): Edit for Other assets. Save writes only what was changed, on the asset as it is when Save is pressed, so a value
// a merge brought while the sheet was open isn't put back (AUDIT 2.4.202). Nothing changed: nothing written, no edit time.
// An empty or unreadable Value is no change, and the box shows the value again when left (as TODO 147); a typed 0 is 0;
// past the box's limit Save is off until the box is cut (TODO 152, PR C). A value that's missing opens empty (TODO 152).
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import EditAssetSheet from "./EditAssetSheet";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, moneyMaxFor, type LocalFinancials, type StoredAsset } from "../lib/localData";

afterEach(() => { cleanup(); vi.useRealTimers(); });

const A_S1 = "What it's worth today. Past months' net worth stays as it was.";
const CAR: StoredAsset = { id: "a1", name: "Car", value: 10000, currency: "USD", createdAt: "2026-09-15T09:00:00.000Z", updatedAt: "2026-09-15T09:00:00.000Z" };
const FLAT: StoredAsset = { id: "a2", name: "Flat", value: 900_000_000, currency: "LBP", lbpRateAtEntry: 89_500, createdAt: "2026-08-01T09:00:00.000Z" };
const base = (assets: StoredAsset[] = [CAR, FLAT]) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, assets }) as LocalFinancials;

let writes: LocalFinancials[] = [];
let closes = 0;
let setData: (d: LocalFinancials) => void = () => {};
/** The sheet as the page opens it: the asset as it is now, re-rendered when the data changes; closed for real. */
function open(d: LocalFinancials = base(), id = "a1") {
  writes = []; closes = 0;
  function Live() {
    const [data, set] = useState(d);
    setData = set;
    const [shown, setShown] = useState(true);
    const asset = data.assets.find((a) => a.id === id);
    return (
      <ThemeProvider>
        {shown && asset ? <EditAssetSheet asset={asset} financials={data} onChange={(n) => { writes.push(n); set(n); }} onClose={() => { closes++; setShown(false); }} /> : null}
      </ThemeProvider>
    );
  }
  render(<Live />);
}
const box = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, v: string) => fireEvent.change(box(id), { target: { value: v } });
const leave = (id: string) => fireEvent.blur(box(id));
const saveBtn = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
const save = () => fireEvent.click(saveBtn());
const car = (d: LocalFinancials) => d.assets.find((a) => a.id === "a1")!;

describe("the sheet", () => {
  it("Edit asset: Name and Value, the value's currency in its label and not changeable, A-S1 under Value and describing it", () => {
    open();
    expect(screen.getByRole("dialog", { name: "Edit asset" }).getAttribute("aria-modal")).toBe("true");
    expect(box("edit-asset-name").value).toBe("Car");
    expect(box("edit-asset-value").value).toBe("10,000");
    expect(screen.getByText("Value ($)")).toBeTruthy();
    expect(screen.getByText(A_S1)).toBeTruthy();
    expect(box("edit-asset-value").getAttribute("aria-describedby")).toBe(screen.getByText(A_S1).id);
    expect(screen.queryByRole("button", { name: /USD|LBP|L£/ })).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Close", "Save", "Cancel"]);
  });

  it("a lira asset: L£ in the label, its own limit", () => {
    open(base(), "a2");
    expect(screen.getByText("Value (L£)")).toBeTruthy();
    expect(box("edit-asset-value").value).toBe("900,000,000");
  });

  it("a value that's missing opens empty, never 0, null or NaN", () => {
    open(base([{ ...CAR, value: null }]));
    expect(box("edit-asset-value").value).toBe("");
    expect(document.body.textContent).not.toMatch(/null|NaN|\$0/);
  });
});

describe("Save writes only what was changed", () => {
  it("the value: one write, stamped; the id, the dates, the currency, the rate and the other assets untouched", () => {
    open();
    type("edit-asset-value", "8500");
    save();
    expect(writes).toHaveLength(1);
    const out = writes[0];
    expect(car(out)).toEqual({ ...CAR, value: 8500, updatedAt: car(out).updatedAt });
    expect(car(out).updatedAt).not.toBe(CAR.updatedAt);
    expect(out.assets[1]).toBe(FLAT);
    expect(closes).toBe(1);
  });

  it("a lira asset's value: its currency and its rate kept", () => {
    open(base(), "a2");
    type("edit-asset-value", "1000000000");
    save();
    expect(writes[0].assets[1]).toEqual({ ...FLAT, value: 1_000_000_000, updatedAt: writes[0].assets[1].updatedAt });
  });

  it("the name, trimmed; the value untouched", () => {
    open();
    type("edit-asset-name", "  Old car ");
    save();
    expect(car(writes[0])).toEqual({ ...CAR, name: "Old car", updatedAt: car(writes[0]).updatedAt });
  });

  it("both", () => {
    open();
    type("edit-asset-name", "Old car");
    type("edit-asset-value", "8500");
    save();
    expect(car(writes[0])).toMatchObject({ name: "Old car", value: 8500 });
  });

  it("nothing changed: nothing written and no edit time; it closes", () => {
    open();
    save();
    expect(writes).toEqual([]);
    expect(closes).toBe(1);
  });

  it("typed back to what it is: nothing written", () => {
    open();
    type("edit-asset-name", "Cars");
    type("edit-asset-name", "Car");
    type("edit-asset-value", "9000");
    type("edit-asset-value", "10000");
    save();
    expect(writes).toEqual([]);
  });

  it("a typed 0 is 0", () => {
    open();
    type("edit-asset-value", "0");
    save();
    expect(car(writes[0]).value).toBe(0);
  });

  it("an emptied Value is no change, and the name typed is still saved", () => {
    open();
    type("edit-asset-name", "Old car");
    type("edit-asset-value", "");
    save();
    expect(car(writes[0])).toMatchObject({ name: "Old car", value: 10000 });
  });

  it.each([[""], ["."], ["-"]])("Value %j left: it shows the value again, and Save writes nothing", (v) => {
    open();
    type("edit-asset-value", v);
    leave("edit-asset-value");
    expect(box("edit-asset-value").value).toBe("10,000");
    save();
    expect(writes).toEqual([]);
  });

  it("a blank name: Save does nothing, and the sheet stays", () => {
    open();
    type("edit-asset-name", "   ");
    type("edit-asset-value", "8500");
    save();
    expect(writes).toEqual([]);
    expect(closes).toBe(0);
    expect(screen.getByRole("dialog", { name: "Edit asset" })).toBeTruthy();
  });

  it("past the box's limit: Save is off; left, the box is cut and says so, and Save writes the limit", () => {
    open();
    const max = moneyMaxFor("USD", 89_500);
    type("edit-asset-value", String(max * 10));
    expect(saveBtn().disabled).toBe(true);
    leave("edit-asset-value");
    expect(saveBtn().disabled).toBe(false);
    expect(document.body.textContent).toContain("the most this box takes");
    save();
    expect(car(writes[0]).value).toBe(max);
  });

  it("a value that's missing: Save with the box empty leaves it missing (nothing written); a typed figure fixes it", () => {
    open(base([{ ...CAR, value: null }]));
    save();
    expect(writes).toEqual([]);
    cleanup();
    open(base([{ ...CAR, value: null }]));
    type("edit-asset-value", "7000");
    save();
    expect(car(writes[0]).value).toBe(7000);
  });
});

describe("another device's change, merged while the sheet is open (AUDIT 2.4.202)", () => {
  const merged = (patch: Partial<StoredAsset>) => act(() => { setData(base([{ ...CAR, ...patch, updatedAt: "2026-12-04T10:00:00.000Z" }, FLAT])); });

  it("only the name typed: the merged value stays", () => {
    open();
    type("edit-asset-name", "Old car");
    merged({ value: 9200 });
    save();
    expect(car(writes[0])).toMatchObject({ name: "Old car", value: 9200 });
  });

  it("the value typed: the typed one", () => {
    open();
    type("edit-asset-value", "8500");
    merged({ value: 9200 });
    save();
    expect(car(writes[0]).value).toBe(8500);
  });

  it("only the value typed: the merged name stays", () => {
    open();
    type("edit-asset-value", "8500");
    merged({ name: "Family car" });
    save();
    expect(car(writes[0])).toMatchObject({ name: "Family car", value: 8500 });
  });

  it("nothing typed: the boxes show what was merged, and Save writes nothing", () => {
    open();
    merged({ name: "Family car", value: 9200 });
    expect(box("edit-asset-name").value).toBe("Family car");
    expect(box("edit-asset-value").value).toBe("9,200");
    save();
    expect(writes).toEqual([]);
  });
});

describe("the ways out write nothing", () => {
  for (const [how, out] of [
    ["Cancel", () => fireEvent.click(screen.getByRole("button", { name: "Cancel" }))],
    ["the ✕", () => fireEvent.click(screen.getByRole("button", { name: "Close" }))],
    ["Escape", () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })],
  ] as [string, () => void][]) {
    it(`${how}, untouched: closes`, () => {
      open();
      out();
      expect(writes).toEqual([]);
      expect(closes).toBe(1);
    });
  }
  it("Cancel after typing: nothing written", () => {
    open();
    type("edit-asset-value", "8500");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(writes).toEqual([]);
  });
});
