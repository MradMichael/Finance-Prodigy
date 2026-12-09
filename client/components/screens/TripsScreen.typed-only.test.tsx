// TODO 151 (owner-approved 2026-12-07; the plan's rule extended to Trips' inline edit, as reported in the plan): the form was
// a draft captured at "Edit trip", and "Save changes" wrote every field back, with an edit time.
//   - An untouched field shows the trip as it is now; Save writes only the fields typed that differ from the trip at Save;
//     nothing changed writes nothing and stamps nothing. A missing budget left untouched stays missing (it was saved as 0).
//   - Q1 (owner): a field typed here and also changed on another device says so under it, before Save. The category budgets,
//     the places and the notes say it without the new value (a list, or long text).
// Money in USD, as every trip figure.
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, act, within } from "@testing-library/react";
import TripsScreen from "./TripsScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials } from "../../lib/localData";
import type { StoredTrip } from "../../lib/trips";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const LISBON: StoredTrip = { id: "trip-lis", name: "Lisbon", startDate: "2026-11-02", endDate: "2026-11-09", budgetUSD: 1200, categoryBudgetsUSD: { dining: 400 }, notes: "Pack light", createdAt: "2026-10-12T09:00:00.000Z", updatedAt: "2026-10-12T09:00:00.000Z" };
const base = (t: StoredTrip = LISBON) => ({ ...DEFAULT_DATA, lbpRate: 89_500, lbpRateHistory: [], transactions: [], trips: [t] }) as LocalFinancials;

let writes: LocalFinancials[] = [];
let current: LocalFinancials = base();
let setData: (d: LocalFinancials) => void = () => {};
function open(d: LocalFinancials = base()) {
  writes = []; current = d;
  function Live() {
    const [data, set] = useState(d);
    setData = (n) => { current = n; set(n); };
    return <ThemeProvider><TripsScreen financials={data} onChange={(n) => { writes.push(n); current = n; set(n); }} /></ThemeProvider>;
  }
  render(<Live />);
  fireEvent.click(within(screen.getByRole("region", { name: d.trips![0].name })).getByRole("button", { name: "Edit trip" }));
}
const merge = (f: (d: LocalFinancials) => LocalFinancials) => act(() => setData(f(current)));
const withTrip = (patch: Partial<StoredTrip>) => (d: LocalFinancials) => ({ ...d, trips: (d.trips ?? []).map((t) => ({ ...t, ...patch, updatedAt: "2026-11-05T09:00:00.000Z" })) });

const P = "trip-edit-trip-lis";
const box = (id: string) => document.getElementById(`${P}-${id}`) as HTMLInputElement;
const type = (id: string, v: string) => fireEvent.change(box(id), { target: { value: v } });
const typeDate = (id: string, iso: string) => fireEvent.change(box(id).parentElement!.querySelector('input[type="date"]')!, { target: { value: iso } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
const form = () => screen.queryByRole("form", { name: "Edit trip" });
const tripOf = (d: LocalFinancials) => d.trips![0];
const lineUnder = (id: string) => (box(id).getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean)
  .map((i) => document.getElementById(i)?.textContent ?? "").filter((t) => /another device/.test(t));
const anyLine = () => document.body.textContent?.match(/[^.]*another device[^.]*\./g) ?? [];

describe("an untouched field follows the trip as it is now", () => {
  it("a budget, an end date and notes another device changed show in the open form", () => {
    open();
    merge(withTrip({ budgetUSD: 1500, endDate: "2026-11-12", notes: "Pack light. Book the tram." }));
    expect(box("budget").value).toBe("1,500");
    expect(box("end-day").value).toBe("12");
    expect(box("notes").value).toBe("Pack light. Book the tram.");
  });
});

describe("Save writes only the fields typed that differ", () => {
  it("nothing typed: nothing written, no edit time, and the form closes", () => {
    open();
    save();
    expect(writes).toHaveLength(0);
    expect(form()).toBeNull();
  });

  it("fields typed to the values they already have: nothing written", () => {
    open();
    type("name", "Lisbon");
    type("budget", "1200");
    type("notes", "Pack light");
    save();
    expect(writes).toHaveLength(0);
  });

  it("the name typed while another device changed the budget: the name written, the other device's budget kept", () => {
    open();
    merge(withTrip({ budgetUSD: 1500 }));
    type("name", "Lisbon and Porto");
    save();
    expect(writes).toHaveLength(1);
    expect(tripOf(writes[0])).toMatchObject({ id: "trip-lis", name: "Lisbon and Porto", budgetUSD: 1500, startDate: "2026-11-02", endDate: "2026-11-09", categoryBudgetsUSD: { dining: 400 }, notes: "Pack light", createdAt: LISBON.createdAt });
    expect(tripOf(writes[0]).updatedAt).not.toBe("2026-11-05T09:00:00.000Z");
  });

  it("the start typed while another device changed the notes and the category budgets: theirs kept", () => {
    open();
    merge(withTrip({ notes: "Book the tram.", categoryBudgetsUSD: { dining: 450, transport: 100 } }));
    typeDate("start-day", "2026-11-01");
    save();
    expect(tripOf(writes[0])).toMatchObject({ startDate: "2026-11-01", notes: "Book the tram.", categoryBudgetsUSD: { dining: 450, transport: 100 } });
  });

  it("a missing budget left untouched stays missing, never 0", () => {
    open(base({ ...LISBON, budgetUSD: null }));
    type("name", "Lisbon and Porto");
    save();
    expect(tripOf(writes[0]).name).toBe("Lisbon and Porto");
    expect(tripOf(writes[0]).budgetUSD).toBeNull();
  });

  it("an end date typed before the start the other device moved later is refused, with the reason, and nothing saved", () => {
    open();
    typeDate("end-day", "2026-11-05");
    merge(withTrip({ startDate: "2026-11-06" }));
    save();
    expect(writes).toHaveLength(0);
    expect(within(form()!).getByText("The end date can't be before the start date.")).toBeTruthy();
  });
});

describe("a field typed here and also changed on another device says so under it, before Save", () => {
  it("text: the name, quoted", () => {
    open();
    type("name", "Lisbon and Porto");
    expect(anyLine()).toEqual([]);
    merge(withTrip({ name: "Portugal" }));
    expect(lineUnder("name")).toEqual(['Changed on another device to "Portugal" while you were editing. Saving keeps yours.']);
  });

  it("money: the budget, in dollars", () => {
    open();
    type("budget", "1300");
    merge(withTrip({ budgetUSD: 1500 }));
    expect(lineUnder("budget")).toEqual(["Changed on another device to $1,500.00 while you were editing. Saving keeps yours."]);
  });

  it("a date: the end", () => {
    open();
    typeDate("end-day", "2026-11-10");
    merge(withTrip({ endDate: "2026-11-12" }));
    expect(lineUnder("end-day")).toEqual(["Changed on another device to 12/11/2026 while you were editing. Saving keeps yours."]);
  });

  it("the category budgets and the notes: said without the new value", () => {
    open();
    type("cat-amount-0", "450");
    type("notes", "Pack light, bring a jacket");
    merge(withTrip({ categoryBudgetsUSD: { dining: 500 }, notes: "Book the tram." }));
    expect(lineUnder("cat-amount-0")).toEqual(["Changed on another device while you were editing. Saving keeps yours."]);
    expect(lineUnder("notes")).toEqual(["Changed on another device while you were editing. Saving keeps yours."]);
  });

  it("no line for a field not typed, though it changed; none when changed to what was typed", () => {
    open();
    type("budget", "1500");
    merge(withTrip({ budgetUSD: 1500, name: "Portugal", notes: "Book the tram." }));
    expect(anyLine()).toEqual([]);
  });
});

const saveButton = () => screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement;
const finishUnder = (id: string) => (box(id).getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean)
  .map((i) => document.getElementById(i)?.textContent ?? "").filter((t) => /Finish the date/.test(t));

describe("a half-typed date: Save waits until it's whole, and the date says so (owner, 2026-12-09)", () => {
  it("the start: another device's doesn't replace it; Save is off until it's whole, then saves it", () => {
    open();
    type("start-day", "1");
    expect(saveButton().disabled).toBe(true);
    expect(finishUnder("start-day")).toEqual(["Finish the date to save."]);
    merge(withTrip({ startDate: "2026-11-03", name: "Portugal" }));
    expect(box("start-day").value).toBe("1");
    expect(lineUnder("start-day")).toEqual(["Changed on another device to 03/11/2026 while you were editing. Saving keeps yours."]);
    save();
    expect(writes).toHaveLength(0);
    type("start-day", "05");
    expect(saveButton().disabled).toBe(false);
    save();
    expect(tripOf(writes[0])).toMatchObject({ startDate: "2026-11-05", name: "Portugal" });
  });

  it("the end: the same", () => {
    open();
    type("end-day", "1");
    expect(saveButton().disabled).toBe(true);
    expect(finishUnder("end-day")).toEqual(["Finish the date to save."]);
    type("end-day", "10");
    expect(saveButton().disabled).toBe(false);
    save();
    expect(tripOf(writes[0])).toMatchObject({ endDate: "2026-11-10" });
  });
});
