// Plan D: which categories are planned payments is the person's own choice, kept as its own list (categories can't
// carry a flag: the built-in ones are fixed in code). Unmarking the last one leaves an empty list, not none, so two
// devices can tell an undo from never having chosen.
import { describe, it, expect } from "vitest";
import { plannedSet, setPlanned } from "./plannedCategories";
import { DEFAULT_DATA, type LocalFinancials } from "./localData";

const base = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, ...o }) as LocalFinancials;

describe("planned categories", () => {
  it("none chosen: an empty set", () => {
    expect([...plannedSet(base())]).toEqual([]);
  });
  it("marking one adds it, once, in order; other fields are kept", () => {
    const a = setPlanned(base({ income: 5 }), "rent", true);
    const b = setPlanned(setPlanned(a, "education", true), "rent", true);
    expect(b.plannedCategories).toEqual(["education", "rent"]);
    expect(b.income).toBe(5);
    expect([...plannedSet(b)]).toEqual(["education", "rent"]);
  });
  it("unmarking removes it; the last one leaves an empty list", () => {
    const a = setPlanned(base({ plannedCategories: ["rent"] }), "rent", false);
    expect(a.plannedCategories).toEqual([]);
  });
  it("never changes the copy it is given", () => {
    const d = base({ plannedCategories: ["rent"] });
    setPlanned(d, "education", true);
    expect(d.plannedCategories).toEqual(["rent"]);
  });
});
