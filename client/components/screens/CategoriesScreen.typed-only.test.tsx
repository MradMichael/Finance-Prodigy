// TODO 151 (owner-approved 2026-12-07; the plan's rule extended to Categories' inline edit, as reported in the plan): the
// emoji, name and usual type were captured at "Edit" and all written back by Save, with an edit time.
//   - An untouched box shows the category as it is now; Save writes only the fields typed that differ from the category at
//     Save; nothing changed writes nothing and stamps nothing.
//   - Q1 (owner): a field typed here and also changed on another device says so under it, before Save.
import { describe, it, expect, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import CategoriesScreen from "./CategoriesScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type CustomCategory } from "../../lib/localData";

afterEach(cleanup);

const PETS: CustomCategory = { value: "pet-care", label: "Pet care", icon: "🐾", usualBucket: "NEEDS", updatedAt: "2026-11-01T09:00:00.000Z" };
const base = (c: CustomCategory = PETS) => ({ ...DEFAULT_DATA, income: 3000, customCategories: [c], categoryRules: [], transactions: [], recurring: [] }) as LocalFinancials;

let writes: LocalFinancials[] = [];
let current: LocalFinancials = base();
let setData: (d: LocalFinancials) => void = () => {};
function open(d: LocalFinancials = base()) {
  writes = []; current = d;
  function Live() {
    const [data, set] = useState(d);
    setData = (n) => { current = n; set(n); };
    return <ThemeProvider><CategoriesScreen financials={data} onChange={(n) => { writes.push(n); current = n; set(n); }} /></ThemeProvider>;
  }
  render(<Live />);
  fireEvent.click(screen.getByRole("button", { name: "Edit Pet care category" }));
}
const merge = (f: (d: LocalFinancials) => LocalFinancials) => act(() => setData(f(current)));
const withCat = (patch: Partial<CustomCategory>) => (d: LocalFinancials) => ({ ...d, customCategories: (d.customCategories ?? []).map((c) => ({ ...c, ...patch, updatedAt: "2026-11-05T09:00:00.000Z" })) });

const box = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, v: string) => fireEvent.change(box(id), { target: { value: v } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
const catOf = (d: LocalFinancials) => d.customCategories![0];
const lineUnder = (id: string) => (box(id).getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean)
  .map((i) => document.getElementById(i)?.textContent ?? "").filter((t) => /another device/.test(t));
const anyLine = () => document.body.textContent?.match(/[^.]*another device[^.]*\./g) ?? [];

describe("an untouched box follows the category as it is now", () => {
  it("a name, an emoji and a usual type another device changed show in the open editor", () => {
    open();
    merge(withCat({ label: "Pets", icon: "🐶", usualBucket: "WANTS" }));
    expect(box("edit-cat-name").value).toBe("Pets");
    expect(box("edit-cat-icon").value).toBe("🐶");
    expect(box("edit-cat-usual").value).toBe("WANTS");
  });
});

describe("Save writes only the fields typed that differ", () => {
  it("nothing typed: nothing written, no edit time, and the editor closes", () => {
    open();
    save();
    expect(writes).toHaveLength(0);
    expect(document.getElementById("edit-cat-name")).toBeNull();
  });

  it("fields typed to the values they already have: nothing written", () => {
    open();
    type("edit-cat-name", "Pet care");
    type("edit-cat-icon", "🐾");
    type("edit-cat-usual", "NEEDS");
    save();
    expect(writes).toHaveLength(0);
  });

  it("the usual type changed while another device renamed it: the usual type written, the other device's name kept", () => {
    open();
    merge(withCat({ label: "Pets" }));
    type("edit-cat-usual", "WANTS");
    save();
    expect(writes).toHaveLength(1);
    expect(catOf(writes[0])).toMatchObject({ value: "pet-care", label: "Pets", icon: "🐾", usualBucket: "WANTS" });
    expect(catOf(writes[0]).updatedAt).not.toBe("2026-11-05T09:00:00.000Z");
  });

  it("the name typed while another device changed the usual type: the other device's usual type kept", () => {
    open();
    merge(withCat({ usualBucket: "SAVINGS" }));
    type("edit-cat-name", "Pets");
    save();
    expect(catOf(writes[0])).toMatchObject({ label: "Pets", usualBucket: "SAVINGS" });
  });

  it("a name not typed isn't checked against the others: another device's category with the same name doesn't stop a Save", () => {
    open();
    merge((d) => ({ ...d, customCategories: [...(d.customCategories ?? []), { value: "pets", label: "Pet care", icon: "🐶" }] }));
    type("edit-cat-usual", "WANTS");
    save();
    expect(writes).toHaveLength(1);
    expect(catOf(writes[0])).toMatchObject({ label: "Pet care", usualBucket: "WANTS" });
  });

  it("the usual type set to none removes it, as before", () => {
    open();
    type("edit-cat-usual", "");
    save();
    expect(catOf(writes[0])).not.toHaveProperty("usualBucket");
  });
});

describe("a field typed here and also changed on another device says so under it, before Save", () => {
  it("text: the name, quoted", () => {
    open();
    type("edit-cat-name", "Pets");
    expect(anyLine()).toEqual([]);
    merge(withCat({ label: "Animals" }));
    expect(lineUnder("edit-cat-name")).toEqual(['Name: changed on another device to "Animals" while you were editing. Saving keeps yours.']);
  });

  it("the emoji, as it is", () => {
    open();
    type("edit-cat-icon", "🐶");
    merge(withCat({ icon: "🐱" }));
    expect(lineUnder("edit-cat-icon")).toEqual(["Emoji: changed on another device to 🐱 while you were editing. Saving keeps yours."]);
  });

  it("a choice: the usual type, by its label, and cleared", () => {
    open();
    type("edit-cat-usual", "WANTS");
    merge(withCat({ usualBucket: "SAVINGS" }));
    expect(lineUnder("edit-cat-usual")).toEqual(['Changed on another device to "Savings" while you were editing. Saving keeps yours.']);
    merge(withCat({ usualBucket: undefined }));
    expect(lineUnder("edit-cat-usual")).toEqual(["Cleared on another device while you were editing. Saving keeps yours."]);
  });

  it("no line for a field not typed, though it changed; none when changed to what was typed", () => {
    open();
    type("edit-cat-name", "Pets");
    merge(withCat({ label: "Pets", icon: "🐶" }));
    expect(anyLine()).toEqual([]);
  });
});

const column = (id: string) => document.querySelector(`label[for="${id}"]`)!.parentElement!;
const placedUnderRow = (id: string) => {
  const line = document.getElementById(`${id}-elsewhere`)!;
  return { inColumn: column(id).contains(line), underRow: line.parentElement!.contains(column(id)) };
};

describe("under a row of narrow boxes, the lines sit full width under the row, each naming its field (owner, 2026-12-09)", () => {
  it("Emoji and Name", () => {
    open();
    type("edit-cat-icon", "🐶"); type("edit-cat-name", "Pets");
    merge(withCat({ icon: "🐱", label: "Animals" }));
    for (const id of ["edit-cat-icon", "edit-cat-name"]) expect(placedUnderRow(id)).toEqual({ inColumn: false, underRow: true });
  });
});
