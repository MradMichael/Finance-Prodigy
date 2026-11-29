// TODO 140 / AUDIT 2.4.187 (owner, session 69's follow-ups, P2: N3 with S27): after an Income or a Transfer is saved, the
// next entry has no type until one is picked, and "+ Add entry" waits. The form used to keep showing Income (or Transfer)
// while no longer counting it as picked, so a category (a rule's, or one chosen by hand) turned the next income into Needs,
// and a purchase with no category was saved as Income. A category still moves the form between Needs, Wants and Savings
// (T9), and never off Income, Transfer or "not picked". And (TODO 143) the question's other two buttons don't drop the
// focus: "Record as paid back to me" goes to "Money borrowed for"; "Keep as income" to the description, except on a touch
// screen, where the keyboard would cover the form (as Log again does).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import InputPanel from "../InputPanel";
import { computeDashboard } from "../../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 10, 29, 12, 0), toFake: ["Date"] }); }); // 29 November 2026
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const S27 = "Pick a type for this entry.";
let latest: LocalFinancials;
function Harness({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  latest = d;
  return <InputPanel financials={d} dashData={computeDashboard(d)} onChange={setD} onEdit={vi.fn()} onPay={vi.fn()} />;
}
const RULES = [{ id: "r1", keyword: "rent", category: "rent" }, { id: "r2", keyword: "Spinneys", category: "groceries" }, { id: "r3", keyword: "fuel", category: "transport" }, { id: "r4", keyword: "cinema", category: "entertainment" }];
const start = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, cards: [], debts: [], transactions: [], emergencyFundOpeningBalance: 500, ...o }) as LocalFinancials;
const tiles = () => screen.getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") !== null && /Needs|Wants|Savings|Income|Transfer/.test(b.textContent ?? ""));
const tile = (t: string) => tiles().find((b) => b.textContent?.includes(t))!;
const pressed = () => tiles().filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent!.replace(/[^A-Za-z]/g, ""));
const type = (id: string, v: string) => fireEvent.change(document.getElementById(id)!, { target: { value: v } });
const addButton = () => screen.getByRole("button", { name: /\+ Add entry/ }) as HTMLButtonElement;
const desc = () => document.getElementById("tx-desc") as HTMLInputElement;
const open = (d = start()) => { render(<Harness initial={d} />); };
/** A first entry of this type, saved: the form is as it is after it. */
function saved(t: string, d = start({ categoryRules: RULES } as Partial<LocalFinancials>)) {
  open(d);
  fireEvent.click(tile(t));
  type("tx-amount", "10");
  type("tx-desc", "First");
  fireEvent.click(addButton());
  expect(latest.transactions).toHaveLength(1);
}

describe("after money in, the next entry waits for a type", () => {
  it.each<[string, string, string, string | null, string]>([
    ["Income", "an income a rule calls Rent", "Rental income", null, "INCOME"],
    ["Income", "an income with no rule", "Bonus again", null, "INCOME"],
    ["Income", "a purchase a rule calls Groceries", "Spinneys", null, "NEEDS"],
    ["Income", "a purchase with no rule", "Market", null, "NEEDS"],
    ["Income", "a category chosen by hand", "Shop", "groceries", "NEEDS"],
    ["Transfer", "a purchase a rule calls Transport", "Fuel", null, "NEEDS"],
  ])("after %s: %s", (first, _what, description, category, then) => {
    saved(first);
    expect(pressed()).toEqual([]);
    expect(screen.getByText(S27)).toBeTruthy();
    type("tx-amount", "50");
    type("tx-desc", description);
    if (category) type("tx-category", category);
    expect(pressed()).toEqual([]); // no category picks it
    expect(addButton().disabled).toBe(true);
    fireEvent.keyDown(desc(), { key: "Enter" });
    expect(latest.transactions).toHaveLength(1); // nothing is saved without one
    fireEvent.click(tile(then === "INCOME" ? "Income" : "Needs"));
    expect(screen.queryByText(S27)).toBeNull();
    expect(addButton().disabled).toBe(false);
    fireEvent.click(addButton());
    expect(latest.transactions).toHaveLength(2);
    expect(latest.transactions[0]).toMatchObject({ bucket: then, amount: 50, description });
  });

  it("not even the lira check asks while no type is picked, single or split", () => {
    const asks = () => screen.queryByRole("dialog", { name: "Confirm low LBP amount" });
    saved("Income");
    fireEvent.click(screen.getByRole("button", { name: "L£ LBP" }));
    type("tx-amount", "300");
    type("tx-desc", "Low");
    fireEvent.keyDown(desc(), { key: "Enter" });
    expect(asks()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Split across USD and LBP/ }));
    type("tx-split-usd", "10");
    type("tx-split-lbp", "300");
    fireEvent.keyDown(desc(), { key: "Enter" });
    expect(asks()).toBeNull();
    fireEvent.click(tile("Needs"));
    fireEvent.keyDown(desc(), { key: "Enter" });
    expect(asks()).not.toBeNull();
  });

  it("the line is a status; it isn't on a newly opened form", () => {
    open();
    expect(pressed()).toEqual(["Needs"]);
    expect(screen.queryByText(S27)).toBeNull();
    cleanup();
    saved("Income");
    expect(screen.getByText(S27).getAttribute("role")).toBe("status");
  });

  it("a split entry too, and it can't be saved without a type either", () => {
    open(start({ categoryRules: RULES } as Partial<LocalFinancials>));
    const split = () => fireEvent.click(screen.getByRole("button", { name: /Split across USD and LBP/ }));
    const amounts = () => { type("tx-split-usd", "10"); type("tx-split-lbp", "895000"); };
    fireEvent.click(tile("Income"));
    split();
    amounts();
    fireEvent.click(addButton());
    expect(latest.transactions).toHaveLength(2);
    expect(pressed()).toEqual([]);
    split();
    amounts();
    expect(addButton().disabled).toBe(true);
    fireEvent.keyDown(desc(), { key: "Enter" });
    expect(latest.transactions).toHaveLength(2);
    fireEvent.click(tile("Wants"));
    fireEvent.click(addButton());
    expect(latest.transactions.slice(0, 2).map((t) => t.bucket)).toEqual(["WANTS", "WANTS"]);
  });

  it("after the question's Record as paid back to me, saved", () => {
    open();
    fireEvent.click(tile("Income"));
    type("tx-amount", "25");
    type("tx-desc", "DAD for Fuel");
    fireEvent.click(screen.getByRole("button", { name: "Record as paid back to me" }));
    fireEvent.click(addButton());
    expect(latest.transactions[0]).toMatchObject({ bucket: "TRANSFER" });
    expect(pressed()).toEqual([]);
  });

  it("Log again picks the past entry's type", () => {
    const past: StoredTransaction = { id: "p1", amount: 12, currency: "USD", bucket: "WANTS", description: "Cinema night", date: "2026-11-10", paymentMethod: "cash", category: "entertainment", createdAt: "2026-11-10T10:00:00.000Z" };
    open(start({ transactions: [past] }));
    fireEvent.click(tile("Income"));
    type("tx-amount", "10");
    type("tx-desc", "First");
    fireEvent.click(addButton());
    expect(pressed()).toEqual([]);
    fireEvent.click(screen.getAllByRole("button", { name: /Log again: Cinema night/ })[0]);
    expect(pressed()).toEqual(["Wants"]);
    expect(screen.queryByText(S27)).toBeNull();
  });

  it("with no type, nothing that belongs to one shows: the Safety net draw, the recurring nudge, a trip by its dates", () => {
    const trip = { id: "trip1", name: "Cyprus", startDate: "2026-11-25", endDate: "2026-12-02", createdAt: "2026-11-01T00:00:00.000Z" };
    const gym = (id: string, date: string): StoredTransaction => ({ id, amount: 30, currency: "USD", bucket: "NEEDS", description: "Gym", date, paymentMethod: "cash" });
    open(start({ trips: [trip], transactions: [gym("g1", "2026-09-10"), gym("g2", "2026-10-10")] } as unknown as Partial<LocalFinancials>));
    fireEvent.click(tile("Income"));
    type("tx-amount", "10");
    type("tx-desc", "First");
    fireEvent.click(addButton());
    type("tx-amount", "30");
    type("tx-desc", "Gym");
    const seen = () => ({ draw: !!screen.queryByText("Pay this from Safety net"), nudge: !!screen.queryByText(/Looks recurring/), trip: (document.getElementById("tx-trip") as HTMLSelectElement).value });
    expect(seen()).toEqual({ draw: false, nudge: false, trip: "" });
    fireEvent.click(tile("Needs"));
    expect(seen()).toEqual({ draw: true, nudge: true, trip: "trip1" });
  });
});

describe("what stays as it was (T9)", () => {
  it.each(["Needs", "Wants", "Savings"])("after %s, the type stays and the next entry follows its category", (first) => {
    saved(first);
    expect(pressed()).toEqual([first]);
    expect(screen.queryByText(S27)).toBeNull();
    type("tx-desc", "Cinema");
    expect(pressed()).toEqual(["Wants"]);
    type("tx-desc", "Fuel");
    expect(pressed()).toEqual(["Needs"]);
  });
  it("a tapped Income isn't moved by a category, a rule's or a hand's", () => {
    open(start({ categoryRules: RULES } as Partial<LocalFinancials>));
    fireEvent.click(tile("Income"));
    type("tx-desc", "Rental income");
    expect(pressed()).toEqual(["Income"]);
    type("tx-category", "groceries");
    expect(pressed()).toEqual(["Income"]);
  });
});

describe("the focus after the question's buttons (TODO 143)", () => {
  const ask = (name: string) => {
    open();
    fireEvent.click(tile("Income"));
    type("tx-amount", "25");
    type("tx-desc", "DAD for Fuel");
    const b = screen.getByRole("button", { name });
    b.focus();
    fireEvent.click(b);
  };
  const pointer = (coarse: boolean) => vi.stubGlobal("matchMedia", (q: string) => ({ matches: coarse && q === "(pointer: coarse)", media: q, addEventListener() {}, removeEventListener() {} }));
  it("Record as paid back to me: to Money borrowed for", () => {
    ask("Record as paid back to me");
    expect(document.activeElement).toBe(screen.getByLabelText("Money borrowed for", { exact: true }));
  });
  it("Keep as income: to the description", () => {
    pointer(false);
    ask("Keep as income");
    expect(document.activeElement).toBe(desc());
  });
  it("Keep as income on a touch screen: not to a field, so no keyboard covers the form", () => {
    pointer(true);
    ask("Keep as income");
    expect(document.activeElement).not.toBe(desc());
  });
});
