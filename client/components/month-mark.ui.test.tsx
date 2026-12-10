// TODO 152, PR B3b (owner, 2026-12-03). N4: a month marked incomplete is a hollow dot on the net-worth charts (a ring with the
// panel's colour inside, told apart from a filled dot without colour), and its tooltip names the month's entries, every one.
// A month with nothing left out is the filled dot and the tooltip as today. G2: Edit goal never stamps a goal achieved while
// an entry feeding it is left out, and keeps a stamp already there; with none left out it stamps and clears as before.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NetWorthDot, netWorthTooltipValue, useTooltipTrigger } from "./overview/netWorthMarks";
import EditGoalSheet from "./EditGoalSheet";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredGoal, type StoredTransaction } from "../lib/localData";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("N4: the dot and the tooltip", () => {
  const dot = (payload: object) => {
    render(<svg><NetWorthDot cx={10} cy={20} payload={payload as never} color="#2a7" hollowFill="#fff" /></svg>);
    return document.querySelector("circle")!;
  };
  it("a marked month: a ring, the panel's colour inside, the line's colour around", () => {
    const c = dot({ ym: "2026-11", value: 480, leftOut: ["Gum (01/11/2026)"] });
    expect([c.getAttribute("fill"), c.getAttribute("stroke"), c.getAttribute("cx"), c.getAttribute("cy")]).toEqual(["#fff", "#2a7", "10", "20"]);
    expect(Number(c.getAttribute("stroke-width"))).toBeGreaterThanOrEqual(2);
  });
  it("a month with nothing left out, or stored before B3b: filled, as today", () => {
    expect(dot({ ym: "2026-11", value: 480, leftOut: [] }).getAttribute("fill")).toBe("#2a7");
    expect(dot({ ym: "2026-11", value: 480 }).getAttribute("fill")).toBe("#2a7");
  });
  it("the tooltip: the figure, then every name for a marked month; the figure alone otherwise", () => {
    expect(netWorthTooltipValue(480, { ym: "2026-11", value: 480 } as never)).toBe("$480");
    expect(netWorthTooltipValue(480, { ym: "2026-11", value: 480, leftOut: [] } as never)).toBe("$480");
    render(<div>{netWorthTooltipValue(480, { ym: "2026-11", value: 480, leftOut: ["A", "B", "C", "D"] } as never)}</div>);
    expect(document.body.textContent).toBe("$480Incomplete. Not counted, amount missing: A, B, C and D.");
  });
});

describe("N4: the tooltip opens by tap on a phone", () => {
  // Seen live (2026-12-03): at 390 with touch, a tap left the tooltip hidden on both charts. The plan's fallback: open on
  // click, where the device can't hover; a computer keeps hover, as today.
  const triggerWith = (matches: boolean | null) => {
    const original = window.matchMedia;
    if (matches === null) (window as { matchMedia?: unknown }).matchMedia = undefined;
    else window.matchMedia = ((q: string) => ({ matches: q === "(hover: none)" ? matches : false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
    let seen = "";
    function Probe() { seen = useTooltipTrigger(); return null; }
    render(<Probe />);
    window.matchMedia = original;
    cleanup();
    return seen;
  };
  it("a device that can't hover (a phone): click, so a tap opens it", () => {
    expect(triggerWith(true)).toBe("click");
  });
  it("a device that can hover, or no media queries at all: hover, as today", () => {
    expect(triggerWith(false)).toBe("hover");
    expect(triggerWith(null)).toBe("hover");
  });
});

describe("G2: Edit goal", () => {
  const LEFT = { id: "x1", amount: null, currency: "USD", bucket: "SAVINGS", description: "Oar", date: "2026-11-30", goalId: "g1" } as unknown as StoredTransaction;
  const goal = (o: Partial<StoredGoal> = {}): StoredGoal =>
    ({ id: "g1", name: "Car", emoji: "🚗", targetAmount: 1000, currentAmount: 1000, openingAmount: 1000, currency: "USD", targetDate: "2027-01-01", ...o }) as StoredGoal;
  function saveWith(d: LocalFinancials, fields: Record<string, string>) {
    cleanup(); // one sheet at a time (a test may save twice)
    const onChange = vi.fn<(f: LocalFinancials) => void>();
    render(<ThemeProvider><EditGoalSheet goal={d.goals[0]} financials={d} onChange={onChange} onClose={vi.fn()} /></ThemeProvider>);
    for (const [id, value] of Object.entries(fields)) fireEvent.change(document.getElementById(id)!, { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    return onChange.mock.calls[0][0].goals[0];
  }
  const data = (g: StoredGoal, transactions: StoredTransaction[]) => ({ ...DEFAULT_DATA, goals: [g], transactions }) as LocalFinancials;
  it("at its target with one left out: not stamped", () => {
    expect(saveWith(data(goal(), [LEFT]), { "edit-goal-name": "Car 2" }).achievedAt).toBeUndefined();
  });
  it("a stamp already there, one left out: kept, even below the target (what's saved isn't known)", () => {
    expect(saveWith(data(goal({ achievedAt: "2026-11-15" }), [LEFT]), { "edit-goal-name": "Car 2" }).achievedAt).toBe("2026-11-15");
    expect(saveWith(data(goal({ achievedAt: "2026-11-15", targetAmount: 5000 }), [LEFT]), { "edit-goal-name": "Car 2" }).achievedAt).toBe("2026-11-15");
  });
  it("none left out: a rename of a goal already met stores no date (TODO 155, D2); cleared below it, as before", () => {
    // It was stamped with the rename's day before D2 (owner, 2026-12-10): a date only when the save is what meets it.
    expect(saveWith(data(goal(), []), { "edit-goal-name": "Car 2" }).achievedAt).toBeUndefined();
    expect(saveWith(data(goal({ targetAmount: 1500 }), []), { "edit-goal-target": "1000" }).achievedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(saveWith(data(goal({ achievedAt: "2026-11-15", targetAmount: 5000 }), []), { "edit-goal-name": "Car 2" }).achievedAt).toBeUndefined();
  });
});
