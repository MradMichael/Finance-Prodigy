// Small words, labels and ways out (docs/plans/audit-small-problems.md, 6).
import { it, expect, vi, beforeEach, afterEach, describe } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import LentScreen from "./screens/LentScreen";
import GoalsScreen from "./screens/GoalsScreen";
import InputPanel from "./InputPanel";
import Sidebar from "./shell/Sidebar";
import { DateFieldDMY } from "./form/Primitives";
import { NAV } from "./screens/shared";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials } from "../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 26, 12, 0)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const base = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 3000, ...o }) as LocalFinancials;

it("Paid back has a Cancel, which saves nothing and clears what was typed", () => {
  const onChange = vi.fn();
  render(<LentScreen financials={base({ moneyLent: [{ id: "l1", person: "Rami", amount: 200, currency: "USD", date: "2026-12-01", repayments: [], createdAt: "2026-12-01T09:00:00.000Z" }] })} onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Paid back" }));
  fireEvent.change(screen.getByLabelText("Amount paid back (USD)"), { target: { value: "500" } });
  fireEvent.click(screen.getByRole("button", { name: "Save repayment" }));
  expect(screen.getByRole("alert")).toBeTruthy(); // more than what's owed
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByLabelText("Amount paid back (USD)")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Paid back" }));
  expect((screen.getByLabelText("Amount paid back (USD)") as HTMLInputElement).value).toBe("");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

describe("no goals yet", () => {
  it("its button opens the place to add one", () => {
    const d = base();
    const onAdd = vi.fn();
    render(<GoalsScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} onEdit={vi.fn()} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole("button", { name: "Add one in My Finances" }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("My Finances opens on Manage with Goals open, once", () => {
    const d = base();
    const onOpened = vi.fn();
    render(<InputPanel financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} onEdit={vi.fn()} onPay={vi.fn()} openGoals onGoalsOpened={onOpened} />);
    expect(screen.getByRole("button", { name: /Manage/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "+ Add goal" })).toBeTruthy();
    expect(onOpened).toHaveBeenCalledTimes(1);
  });
});

describe("for a screen reader", () => {
  it("My Finances is the page's main part, as every other screen is", () => {
    const d = base();
    render(<InputPanel financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} onEdit={vi.fn()} onPay={vi.fn()} />);
    expect(within(screen.getByRole("main")).getByText("Log an entry")).toBeTruthy();
  });

  it("a date's three boxes each have a name", () => {
    render(<><label htmlFor="d">Day you lent it</label><DateFieldDMY id="d" value="2026-12-26" onChange={vi.fn()} /></>);
    expect((screen.getByRole("textbox", { name: "Day you lent it" }) as HTMLInputElement).value).toBe("26");
    expect((screen.getByRole("textbox", { name: "Month (MM)" }) as HTMLInputElement).value).toBe("12");
    expect((screen.getByRole("textbox", { name: "Year (YYYY)" }) as HTMLInputElement).value).toBe("2026");
    cleanup();
    render(<DateFieldDMY value="2026-12-26" onChange={vi.fn()} />); // one with no label of its own
    expect((screen.getByRole("textbox", { name: "Day (DD)" }) as HTMLInputElement).value).toBe("26");
  });
});

it("the wide menu's rows close up on a short window, so every screen fits without scrolling", () => {
  const session = { userId: "u1", email: "u1@example.invalid", name: "U One" } as Parameters<typeof Sidebar>[0]["session"];
  const { container } = render(<Sidebar screen="overview" setScreen={vi.fn()} session={session} onProfile={vi.fn()} syncStatus="idle" />);
  const rows = [...container.querySelectorAll("nav button")];
  expect(rows).toHaveLength(NAV.length);
  expect(rows.every((r) => r.classList.contains("menu-row"))).toBe(true);
  // jsdom lays nothing out, so this adds up the stylesheet's own figures at an 800 px window.
  const css = readFileSync(join(__dirname, "../app/globals.css"), "utf8");
  const shortest = [...css.matchAll(/@media \(max-height: (\d+)px\) \{\s*\.menu-row \{ padding-block: (\d+)px; \}/g)].at(-1)!;
  expect(Number(shortest[1])).toBeGreaterThanOrEqual(800);
  const row = 20 + 2 * Number(shortest[2]) + 2; // the line, its padding, the gap to the next
  const around = 56 + 24 + 87; // the logo row, the list's own padding, the account row when open
  expect(NAV.length * row + around).toBeLessThanOrEqual(800);
});
