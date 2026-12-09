// TODO 151 (owner-approved 2026-12-07): Edit goal follows Edit asset's rule (TODO 145), field by field.
//   - An untouched box shows the goal as it is now, so a change another device made while the sheet is open shows in it.
//   - Save writes only the fields typed that differ from the goal as it is when Save is pressed. Nothing changed: nothing
//     written, no edit time.
//   - Saved: found worse than a label. Captured at opening, an untouched Save read today's progress as typed and wrote a
//     correction that cancelled a contribution the other device added. Now Saved becomes a correction only when typed,
//     against the progress at Save.
//   - Q1 (owner): when a field typed here was also changed on another device while the sheet is open, a line under that field
//     says so before Save ("Changed on another device to $X while you were editing. Saving keeps yours."). Only then.
// Money in the goal's own currency (USD here).
import { describe, it, expect, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import EditGoalSheet from "./EditGoalSheet";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, goalProgress, type LocalFinancials, type StoredGoal, type StoredTransaction } from "../lib/localData";

afterEach(cleanup);

const GOAL: StoredGoal = { id: "g1", name: "Car", emoji: "🚗", targetAmount: 2000, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate: "2027-01-01", updatedAt: "2026-11-01T09:00:00.000Z" } as StoredGoal;
const saved = (id: string, amount: number, date = "2026-11-02"): StoredTransaction =>
  ({ id, amount, currency: "USD", bucket: "SAVINGS", description: "saved", date, goalId: "g1", createdAt: `${date}T09:00:00.000Z` }) as StoredTransaction;
const base = (g: StoredGoal = GOAL, transactions: StoredTransaction[] = [saved("t1", 1000)]) => ({ ...DEFAULT_DATA, income: 3000, goals: [g], transactions }) as LocalFinancials;

let writes: LocalFinancials[] = [];
let closes = 0;
let current: LocalFinancials = base();
let setData: (d: LocalFinancials) => void = () => {};
/** The sheet as the page opens it: the goal as it is now, re-rendered when the data changes (a merge); closed for real. */
function open(d: LocalFinancials = base()) {
  writes = []; closes = 0; current = d;
  function Live() {
    const [data, set] = useState(d);
    setData = (n) => { current = n; set(n); };
    const [shown, setShown] = useState(true);
    const goal = data.goals.find((g) => g.id === "g1");
    return (
      <ThemeProvider>
        {shown && goal ? <EditGoalSheet goal={goal} financials={data} onChange={(n) => { writes.push(n); current = n; set(n); }} onClose={() => { closes++; setShown(false); }} /> : null}
      </ThemeProvider>
    );
  }
  render(<Live />);
}
/** Another device's change arriving while the sheet is open: the fetch's merge, re-rendering the page. */
const merge = (f: (d: LocalFinancials) => LocalFinancials) => act(() => setData(f(current)));
const withGoal = (patch: Partial<StoredGoal>) => (d: LocalFinancials) => ({ ...d, goals: d.goals.map((g) => ({ ...g, ...patch, updatedAt: "2026-11-05T09:00:00.000Z" })) });
const withEntry = (t: StoredTransaction) => (d: LocalFinancials) => ({ ...d, transactions: [t, ...d.transactions] });

const box = (id: string) => document.getElementById(id) as HTMLInputElement;
const type = (id: string, v: string) => fireEvent.change(box(id), { target: { value: v } });
const typeDate = (id: string, iso: string) => fireEvent.change(box(id).parentElement!.querySelector('input[type="date"]')!, { target: { value: iso } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
const goalOf = (d: LocalFinancials) => d.goals[0];
const corrections = (d: LocalFinancials) => d.transactions.filter((t) => !["t1", "t2"].includes(t.id));
const lineUnder = (id: string) => {
  const ids = (box(id).getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
  return ids.map((i) => document.getElementById(i)?.textContent ?? "").filter((t) => /another device/.test(t));
};
const anyLine = () => document.body.textContent?.match(/[^.]*another device[^.]*\./g) ?? [];

describe("an untouched box follows the goal as it is now", () => {
  it("a target another device changed shows in the box", () => {
    open();
    merge(withGoal({ targetAmount: 1500 }));
    expect(box("edit-goal-target").value).toBe("1,500");
  });

  it("Saved shows the progress now, a contribution from another device included", () => {
    open();
    merge(withEntry(saved("t2", 200)));
    expect(box("edit-goal-saved").value).toBe("1,200");
  });
});

describe("Save writes only the fields typed that differ", () => {
  it("nothing typed: nothing written, no edit time, and the sheet closes", () => {
    open();
    save();
    expect(writes).toHaveLength(0);
    expect(closes).toBe(1);
  });

  it("a field typed to the value it already has: nothing written", () => {
    open();
    type("edit-goal-name", "Car");
    type("edit-goal-target", "2000");
    type("edit-goal-saved", "1000");
    save();
    expect(writes).toHaveLength(0);
    expect(closes).toBe(1);
  });

  it("the name typed while another device changed the target: the name written, the other device's target kept", () => {
    open();
    merge(withGoal({ targetAmount: 1500 }));
    type("edit-goal-name", "New car");
    save();
    expect(writes).toHaveLength(1);
    expect(goalOf(writes[0])).toMatchObject({ name: "New car", targetAmount: 1500, emoji: "🚗", targetDate: "2027-01-01" });
    expect(goalOf(writes[0]).updatedAt).not.toBe("2026-11-05T09:00:00.000Z");
  });

  it("the date typed while another device changed the name: the date written, the other device's name kept", () => {
    open();
    merge(withGoal({ name: "Car fund" }));
    typeDate("edit-goal-date", "2027-03-01");
    save();
    expect(goalOf(writes[0])).toMatchObject({ name: "Car fund", targetDate: "2027-03-01" });
  });
});

describe("Saved: a correction only when typed, against the progress at Save", () => {
  it("a contribution another device added while the sheet was open stands: Save untouched writes no correction", () => {
    open();
    merge(withEntry(saved("t2", 200)));
    type("edit-goal-name", "New car");
    save();
    expect(corrections(writes[0])).toEqual([]);
    expect(goalProgress(goalOf(writes[0]), writes[0])).toBe(1200);
  });

  it("a typed Saved is corrected against the progress at Save, not at opening", () => {
    open();
    merge(withEntry(saved("t2", 200)));
    type("edit-goal-saved", "1500");
    save();
    expect(corrections(writes[0]).map((t) => t.goalAmount)).toEqual([300]);
    expect(goalProgress(goalOf(writes[0]), writes[0])).toBe(1500);
  });

  it("an emptied Saved is still no change", () => {
    open();
    type("edit-goal-saved", "");
    save();
    expect(writes).toHaveLength(0);
  });

  it("the achieved stamp isn't worked out again when nothing changed", () => {
    open(base({ ...GOAL, targetAmount: 1000, achievedAt: "2026-11-02" }));
    merge(withGoal({ targetAmount: 1500 })); // another device raised the target
    save();
    expect(writes).toHaveLength(0);
    expect(goalOf(current)).toMatchObject({ targetAmount: 1500, achievedAt: "2026-11-02" });
  });
});

describe("a field typed here and also changed on another device says so under it, before Save", () => {
  it("money: the target", () => {
    open();
    type("edit-goal-target", "1800");
    expect(anyLine()).toEqual([]);
    merge(withGoal({ targetAmount: 1500 }));
    expect(lineUnder("edit-goal-target")).toEqual(["Target: changed on another device to $1,500.00 while you were editing. Saving keeps yours."]);
    expect(box("edit-goal-target").value).toBe("1,800"); // what was typed stays
    save();
    expect(goalOf(writes[0]).targetAmount).toBe(1800); // Save writes what was typed, as said
  });

  it("money: Saved, when a contribution arrives after it was typed", () => {
    open();
    type("edit-goal-saved", "1500");
    merge(withEntry(saved("t2", 200)));
    expect(lineUnder("edit-goal-saved")).toEqual(["Saved: changed on another device to $1,200.00 while you were editing. Saving keeps yours."]);
  });

  it("text: the name, quoted", () => {
    open();
    type("edit-goal-name", "New car");
    merge(withGoal({ name: "Car fund" }));
    expect(lineUnder("edit-goal-name")).toEqual(['Name: changed on another device to "Car fund" while you were editing. Saving keeps yours.']);
  });

  it("the emoji, as it is", () => {
    open();
    type("edit-goal-emoji", "🏎️");
    merge(withGoal({ emoji: "🎯" }));
    expect(lineUnder("edit-goal-emoji")).toEqual(["Emoji: changed on another device to 🎯 while you were editing. Saving keeps yours."]);
  });

  it("a date, as the app shows dates", () => {
    open();
    typeDate("edit-goal-date", "2027-03-01");
    merge(withGoal({ targetDate: "2027-06-15" }));
    expect(lineUnder("edit-goal-date")).toEqual(["Changed on another device to 15/06/2027 while you were editing. Saving keeps yours."]);
  });

  it("no line for a field not typed, though it changed", () => {
    open();
    type("edit-goal-name", "New car");
    merge(withGoal({ targetAmount: 1500, targetDate: "2027-06-15" }));
    expect(anyLine()).toEqual([]);
  });

  it("no line when the other device changed it to what was typed", () => {
    open();
    type("edit-goal-target", "1500");
    merge(withGoal({ targetAmount: 1500 }));
    expect(anyLine()).toEqual([]);
  });

  it("no line for an emptied Saved (it changes nothing)", () => {
    open();
    type("edit-goal-saved", "");
    merge(withEntry(saved("t2", 200)));
    expect(anyLine()).toEqual([]);
  });

  it("the line is always in place and empty otherwise, and the box is described by it only while it says something", () => {
    open();
    type("edit-goal-target", "1800");
    expect(box("edit-goal-target").getAttribute("aria-describedby") ?? "").not.toMatch(/elsewhere/);
    merge(withGoal({ targetAmount: 1500 }));
    const id = (box("edit-goal-target").getAttribute("aria-describedby") ?? "").split(" ").find((i) => /elsewhere/.test(i))!;
    expect(document.getElementById(id)!.getAttribute("aria-live")).toBe("polite");
  });
});

/** The field's column: its label's box. */
const column = (id: string) => document.querySelector(`label[for="${id}"]`)!.parentElement!;
const placedUnderRow = (id: string) => {
  const line = document.getElementById(`${id}-elsewhere`)!;
  return { inColumn: column(id).contains(line), underRow: line.parentElement!.contains(column(id)) };
};
const saveButton = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
const finishUnder = (id: string) => (box(id).getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean)
  .map((i) => document.getElementById(i)?.textContent ?? "").filter((t) => /Finish the date/.test(t));

describe("a half-typed date: Save waits until it's whole, and the date says so (owner, 2026-12-09)", () => {
  it("another device's date doesn't replace it; Save is off until it's whole, then saves it", () => {
    open();
    type("edit-goal-date", "1");
    expect(saveButton().disabled).toBe(true);
    expect(finishUnder("edit-goal-date")).toEqual(["Finish the date to save."]);
    merge(withGoal({ targetDate: "2027-06-15", name: "Car fund" }));
    expect(box("edit-goal-date").value).toBe("1");
    expect(lineUnder("edit-goal-date")).toEqual(["Changed on another device to 15/06/2027 while you were editing. Saving keeps yours."]);
    save();
    expect(writes).toHaveLength(0);
    type("edit-goal-date", "20");
    expect(saveButton().disabled).toBe(false);
    expect(finishUnder("edit-goal-date")).toEqual([]);
    save();
    expect(goalOf(writes[0])).toMatchObject({ targetDate: "2027-01-20", name: "Car fund" });
  });
});

describe("under a row of narrow boxes, the lines sit full width under the row, each naming its field (owner, 2026-12-09)", () => {
  it("Emoji and Name, Target and Saved", () => {
    open();
    type("edit-goal-emoji", "🚙"); type("edit-goal-name", "New car"); type("edit-goal-target", "1800"); type("edit-goal-saved", "1100");
    merge(withGoal({ emoji: "🎯", name: "Car fund", targetAmount: 1500 }));
    merge(withEntry(saved("t2", 200)));
    for (const id of ["edit-goal-emoji", "edit-goal-name", "edit-goal-target", "edit-goal-saved"]) expect(placedUnderRow(id)).toEqual({ inColumn: false, underRow: true });
    expect(lineUnder("edit-goal-target")).toEqual(["Target: changed on another device to $1,500.00 while you were editing. Saving keeps yours."]);
  });
});
