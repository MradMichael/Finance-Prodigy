// Where savings are kept (docs/plans/savings-kept-in.md): the safety net says it in Setup, a goal in Edit goal, and the
// Net worth card names what hasn't said it, since that money may be counted twice.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import SetupScreen from "./screens/SetupScreen";
import EditGoalSheet from "./EditGoalSheet";
import NetWorthHead from "./overview/NetWorthHead";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, migrateFinancials, type LocalFinancials, type StoredGoal } from "../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-20T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const trip: StoredGoal = { id: "g1", name: "Seoul trip", emoji: "✈", targetAmount: 4000, currentAmount: 1000, openingAmount: 1000, currency: "USD", targetDate: "2027-07-01", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
const data = (o: Partial<LocalFinancials> = {}): LocalFinancials => migrateFinancials({
  ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 2000, emergencyFundBalance: 3000, emergencyFundOpeningBalance: 3000, goals: [trip],
  trackedBalances: [{ id: "tb-neo", name: "Neo card", paymentMethod: "card", cardId: "c1", startingBalance: 5000, startingDate: "2026-12-01", currency: "USD" }], ...o,
});
const options = (el: HTMLElement) => within(el).getAllByRole("option").map((x) => x.textContent);

describe("Setup's safety net", () => {
  const open = (d: LocalFinancials) => {
    const onChange = vi.fn();
    render(<ThemeProvider><SetupScreen financials={d} dashData={computeDashboard(d)} onChange={onChange} /></ThemeProvider>);
    return { onChange, last: () => onChange.mock.calls.at(-1)![0] as LocalFinancials };
  };
  const field = () => screen.getByLabelText("Safety net kept in") as HTMLSelectElement;

  it("asks which tracked balance it sits in, and stores the pick with the setting's edit time", () => {
    const { last } = open(data());
    expect(options(field())).toEqual(["Not said yet", "Not in a tracked balance", "Neo card"]);
    expect(field().value).toBe("");
    fireEvent.change(field(), { target: { value: "tb-neo" } });
    expect(last().safetyNetKeptIn).toBe("tb-neo");
    expect(last().settingsUpdatedAt?.efTarget).toBe(new Date("2026-12-20T12:00:00").toISOString());
    expect(computeDashboard(last()).netWorth.total).toBe(6000); // 5,000 and the trip: it was 9,000
  });

  it("\"Not in a tracked balance\" is an answer too", () => {
    const { last } = open(data());
    fireEvent.change(field(), { target: { value: "apart" } });
    expect(last().safetyNetKeptIn).toBeNull();
  });

  it("kept apart, it says what spending from it does to the balance that pays", () => {
    const line = /Money spent from it doesn't lower the cash or card you pay with/;
    open(data());
    expect(screen.queryByText(line)).toBeNull();
    cleanup();
    open(data({ safetyNetKeptIn: null }));
    expect(screen.getByText(line)).toBeTruthy();
  });

  it("isn't there with no tracked balance", () => {
    open(data({ trackedBalances: [] }));
    expect(screen.queryByLabelText("Safety net kept in")).toBeNull();
  });
});

describe("Edit goal", () => {
  const open = (d: LocalFinancials) => {
    const onChange = vi.fn();
    render(<ThemeProvider><EditGoalSheet goal={d.goals[0]} financials={d} onChange={onChange} onClose={() => {}} /></ThemeProvider>);
    return onChange;
  };
  const field = () => screen.getByLabelText("Kept in") as HTMLSelectElement;
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

  it("saves where the goal is kept, and nothing else changes", () => {
    const onChange = open(data());
    fireEvent.change(field(), { target: { value: "tb-neo" } });
    save();
    const saved = onChange.mock.calls[0][0] as LocalFinancials;
    const { updatedAt: _a, keptIn, ...rest } = saved.goals[0];
    const { updatedAt: _b, ...before } = trip;
    expect(keptIn).toBe("tb-neo");
    expect(rest).toEqual(before);
    expect(saved.transactions).toEqual([]);
  });

  it("picked and put back, Save writes nothing", () => {
    const onChange = open(data({ goals: [{ ...trip, keptIn: "tb-neo" }] }));
    expect(field().value).toBe("tb-neo");
    fireEvent.change(field(), { target: { value: "apart" } });
    fireEvent.change(field(), { target: { value: "tb-neo" } });
    save();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("a balance that was deleted since reads as not said", () => {
    open(data({ goals: [{ ...trip, keptIn: "tb-gone" }] }));
    expect(field().value).toBe("");
  });
});

describe("the Net worth card", () => {
  const show = (d: LocalFinancials) => {
    const onNavigate = vi.fn();
    render(<ThemeProvider><NetWorthHead netWorth={computeDashboard(d).netWorth} onNavigate={onNavigate}><span /></NetWorthHead></ThemeProvider>);
    return onNavigate;
  };

  it("names what may be counted twice, with a way to each place that settles it", () => {
    const onNavigate = show(data());
    expect(screen.getByText("Safety net and Seoul trip: if this money sits in a balance you track, it's counted twice. Say where it's kept.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open Setup" }));
    fireEvent.click(screen.getByRole("button", { name: "Open Goals" }));
    expect(onNavigate.mock.calls).toEqual([["setup"], ["goals"]]);
  });

  it("says nothing once each has said it", () => {
    show(data({ safetyNetKeptIn: "tb-neo", goals: [{ ...trip, keptIn: null }] }));
    expect(screen.queryByText(/counted twice/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Open Setup" })).toBeNull();
  });

  it("only a goal left to say it: only Goals is offered", () => {
    show(data({ safetyNetKeptIn: null }));
    expect(screen.getByText(/^Seoul trip: if this money/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open Setup" })).toBeNull();
  });

  it("the balance's row says what it includes", () => {
    show(data({ safetyNetKeptIn: "tb-neo", goals: [{ ...trip, keptIn: "tb-neo" }] }));
    fireEvent.click(screen.getByRole("button", { name: /Assets/ }));
    const rows = within(screen.getByRole("list", { name: "Your assets" })).getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Includes Safety net ($3,000.00) and Seoul trip ($1,000.00)");
    expect(rows[0].textContent).toContain("$5,000");
  });

  it("says when a balance holds less than what's kept in it", () => {
    show(data({ safetyNetKeptIn: "tb-neo", goals: [], trackedBalances: [{ ...data().trackedBalances[0], startingBalance: 1200 }] }));
    expect(screen.getByText("Neo card holds $1,200, less than the $3,000 kept in it. Net worth goes by what it holds. Worth a check in Balance Check.")).toBeTruthy();
  });
});
