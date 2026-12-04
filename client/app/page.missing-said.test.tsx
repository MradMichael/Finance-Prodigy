// TODO 152, PR B (owner, 2026-12-02: M2, M4, M6, M7), on the real Home. A row whose figure is missing says so in its own words
// (M2: "Amount missing: edit or remove" where the row has Edit; "remove it and add it again" for an asset or a wish; "update or
// remove" for a tracked balance), keeps the buttons that can fix it and nothing that would act on the missing figure, and a line
// under each total it's left out of names it (M4). Nothing says "Debt-free", "No debts", "debt-free ... from now", "All goals
// achieved", or counts it as paid off or achieved.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, within } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.invalid", name: "U One" };
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn() }));
let given: LocalFinancials;
vi.mock("../lib/localData", async (o) => ({ ...(await o<typeof import("../lib/localData")>()), loadData: vi.fn(async () => given), saveData: vi.fn(async () => {}) }));
vi.mock("../lib/syncSeen", async (o) => ({ ...(await o<typeof import("../lib/syncSeen")>()), saveSeen: async () => {}, loadSeen: async () => null }));
vi.mock("../lib/syncService", async (o) => ({
  ...(await o<typeof import("../lib/syncService")>()),
  fetchAndMerge: vi.fn(async () => ({ ok: true, skipped: true })), pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })),
  pushToServer: vi.fn(async () => ({ ok: true, syncedAt: "x" })), hasAutoPulled: () => true, markAutoPulled: vi.fn(), checkEmailExists: vi.fn(async () => true),
}));
import Home from "./page";
import { DEFAULT_DATA } from "../lib/localData";

const AT = "2026-11-20T09:00:00.000Z";
const EDIT = "Amount missing: edit or remove", READD = "Amount missing: remove it and add it again", UPDATE = "Amount missing: update or remove";
const LOAN = { id: "d1", name: "Birch loan", openingBalance: null, balance: null, apr: 10, minPayment: 60, currency: "USD", createdAt: AT };
const BIKE = { id: "g1", name: "Cedar bike", emoji: "B", targetAmount: null, currentAmount: 0, openingAmount: 150, currency: "USD", targetDate: "2027-06-01", createdAt: AT };
const RENT = { id: "r1", name: "Dune rent", emoji: "R", amount: null, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-06-15", endDate: null, totalAmount: null, createdAt: AT };
const WALLET = { id: "b1", name: "Elm wallet", paymentMethod: "cash", currency: "USD", startingBalance: null, startingDate: "2026-11-01" };
const CAR = { id: "a1", name: "Amber car", value: null, currency: "USD", createdAt: AT };
const STOOL = { id: "w1", name: "Hazel stool", emoji: "W", price: null, currency: "USD", priority: "low", createdAt: AT, updatedAt: AT };
const ROME = { id: "t1", name: "Fir trip", startDate: "2026-11-28", endDate: "2026-12-05", budgetUSD: null, createdAt: AT, updatedAt: AT };
const GUM = { id: "x1", amount: null, currency: "USD", bucket: "WANTS", description: "Gum", date: "2026-12-01", paymentMethod: "cash", createdAt: AT, updatedAt: AT };
const EURO = { id: "f1", kind: "in", code: "EUR", amount: null, date: "2026-12-01", description: "Ana", createdAt: AT, updatedAt: AT };
const base = (o: object) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, syncChoice: { enabled: false, decidedAt: AT }, emergencyFundBalance: 500, emergencyFundOpeningBalance: 500, recurringModelNoticeSeen: true, ...o }) as unknown as LocalFinancials;
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open(d: LocalFinancials) {
  given = d;
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 4000 });
  await pass(500);
}
const go = async (name: string) => { fireEvent.click(screen.getAllByRole("button", { name })[0]); await pass(350); };
async function manage(section: RegExp) {
  await go("My Finances");
  fireEvent.click(screen.getAllByRole("button", { name: /Manage/ })[0]); await pass(80);
  fireEvent.click(screen.getAllByRole("button", { name: section }).at(-1)!); await pass(80);
}
const body = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
/** Each sentence that says there's no debt left, or every goal is met (grep of "ebt-free", "No debts", "achieved" in the screens). */
const NEVER = /Debt-free\. |Debt-free already|debt-free, and every|debt-free \d|No debts|Zero debts|All goals achieved|every goal is achieved/;
/** Projections' step list under "Your plan" ("1. Safety net: ... 2. Debt: ... 3. Goals: ..."), as one line of text. */
const steps = () => {
  const debt = [...document.querySelectorAll("span")].find((s) => /^2\. Debt: /.test(s.textContent ?? ""));
  return (debt?.parentElement?.textContent ?? "(no step list)").replace(/\s+/g, " ");
};

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-02T10:00:00") }); localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("the only debt has no balance", () => {
  const d = () => base({ debts: [LOAN] });
  it("Overview: no \"No debts\"; the debt panel's own sentence, and the line", async () => {
    await open(d());
    expect(body()).not.toMatch(NEVER);
    expect(body()).toContain("Add balances and rates to project your debt-free date.");
    expect(body()).toContain("Not counted, amount missing: Birch loan.");
  });
  it("Debts: the row says so, no \"Paid off\", no pay; no \"Debt-free\"; the line", async () => {
    await open(d());
    await go("Debts");
    expect(body()).not.toMatch(NEVER);
    expect(body()).toContain(EDIT);
    expect(body()).not.toMatch(/Paid off/);
    expect(screen.queryByRole("button", { name: "Record a payment" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Edit debt" }).length).toBeGreaterThan(0);
    expect(body()).toContain("Not counted, amount missing: Birch loan.");
  });
  it("My Finances' Debts: the row says so, no \"Paid off\", no pay", async () => {
    await open(d());
    await manage(/💳\s*Debts/);
    const row = screen.getByText("Birch loan").closest<HTMLElement>("div.rounded-xl")!;
    expect(row.textContent).toContain(EDIT);
    expect(row.textContent).not.toMatch(/Paid off|\$0\.00/);
    expect(within(row).queryByRole("button", { name: "Record a payment" })).toBeNull();
  });
  it("Projections: nothing debt-free; the line", async () => {
    await open(d());
    await go("Projections");
    expect(body()).not.toMatch(NEVER);
    expect(body()).toContain("Not counted, amount missing: Birch loan.");
  });
  it("Projections' step list: the debt step says the amount is missing, never \"already there\" (owner, before merging #38)", async () => {
    await open(d());
    await go("Projections");
    expect(steps()).toContain("2. Debt: amount missing");
    expect(steps()).not.toMatch(/Debt: already there/);
  });
  it("Journey: not a debt paid off", async () => {
    await open(d());
    await go("Journey");
    expect(body()).not.toMatch(/debts? paid off/);
  });
});

it("M7: a debt with only its minimum missing: its balance shows, and the row says so; the plan's line names it", async () => {
  await open(base({ debts: [{ ...LOAN, openingBalance: 400, minPayment: null }] }));
  await go("Debts");
  expect(body()).toContain("$400.00");
  expect(body()).toContain(EDIT);
  await go("Projections");
  expect(body()).toContain("Not counted, amount missing: Birch loan.");
  expect(steps()).toContain("2. Debt: amount missing");
  expect(steps()).not.toMatch(/Debt: already there/);
});

describe("the only goal has no target", () => {
  const d = () => base({ goals: [BIKE] });
  it("Goals: what's saved, and the row says so; no percent, no \"achieved\", no payment; the line", async () => {
    await open(d());
    await go("Goals");
    expect(body()).toContain("$150.00");
    expect(body()).toContain(EDIT);
    expect(body()).not.toMatch(/achieved|100%|\b0%/);
    expect(screen.queryByRole("button", { name: /Add payment/ })).toBeNull();
    expect(body()).toContain("Not counted, amount missing: Cedar bike.");
  });
  it("Overview: the goal says so, not \"achieved!\"", async () => {
    await open(d());
    expect(body()).toContain(EDIT);
    expect(body()).not.toMatch(/achieved!/);
  });
  it("My Finances' Goals: the row says so; no \"Add to this goal\"", async () => {
    await open(d());
    await manage(/🎯\s*Goals/);
    expect(body()).toContain(EDIT);
    expect(body()).not.toMatch(/Achieved|100%/);
    expect(screen.queryByRole("button", { name: "Add to this goal" })).toBeNull();
  });
  it("Projections: no \"All goals achieved\"; the line", async () => {
    await open(d());
    await go("Projections");
    expect(body()).not.toMatch(/All goals achieved|every goal is achieved|every current goal met/);
    expect(body()).toContain("Not counted, amount missing: Cedar bike.");
  });
  it("Projections' step list: the goals step says the amount is missing, never \"already there\"", async () => {
    await open(d());
    await go("Projections");
    expect(steps()).toContain("3. Goals: amount missing");
    expect(steps()).not.toMatch(/Goals: already there/);
  });
  it("Journey: not a goal achieved", async () => {
    await open(d());
    await go("Journey");
    expect(body()).not.toMatch(/goals? achieved/);
  });
});

describe("each other list", () => {
  it("Recurring: the row says so, and the line", async () => {
    await open(base({ recurring: [RENT] }));
    await go("Recurring");
    expect(body()).toContain(EDIT);
    expect(body()).toContain("Not counted, amount missing: Dune rent.");
    await manage(/Recurring Payments/);
    expect(body()).toContain(EDIT);
  });
  // TODO 145: an asset's row has Edit now, so its line is the one for a row with Edit (M2's own rule); it was READD.
  it("Other Assets: edit or remove; the Overview's net worth line", async () => {
    await open(base({ assets: [CAR] }));
    expect(body()).toContain("Not counted, amount missing: Amber car.");
    await manage(/Other Assets/);
    expect(body()).toContain(EDIT);
    expect(body()).not.toContain(READD);
  });
  it("Balance Check: update or remove; no expected figure; Currency's line", async () => {
    await open(base({ trackedBalances: [WALLET] }));
    await go("Balance Check");
    expect(body()).toContain(UPDATE);
    expect(body()).not.toMatch(/Expected now/);
    await go("Currency");
    expect(body()).toContain("Not counted, amount missing: Elm wallet.");
  });
  it("Wishlist: remove it and add it again; no \"Save toward this\"", async () => {
    await open(base({ wishlist: [STOOL] }));
    await go("Wishlist");
    expect(body()).toContain(READD);
    expect(screen.queryByRole("button", { name: /Save toward this/ })).toBeNull();
  });
  it("Trips: the budget says so, never \"Budget $0\"", async () => {
    await open(base({ trips: [ROME] }));
    await go("Trips");
    fireEvent.click(screen.getByRole("button", { name: "List" })); await pass(100);
    expect(within(screen.getByRole("region", { name: "Fir trip" })).getByText(EDIT)).toBeTruthy();
    expect(body()).not.toMatch(/Budget \$0/);
  });
  it("Entries: This month, Transactions, and Edit entry's box", async () => {
    await open(base({ transactions: [GUM] }));
    await go("My Finances");
    expect(screen.getByText(/Gum/).closest("div")!.parentElement!.textContent).toContain(EDIT);
    await go("Transactions");
    expect(body()).toContain(EDIT);
    expect(body()).not.toMatch(/NaN|null/);
    fireEvent.click(screen.getAllByRole("button", { name: "Edit transaction" })[0]); await pass(150);
    expect((document.getElementById("edit-tx-amount") as HTMLInputElement).value).toBe("");
  });
  it("Foreign cash: the line says so", async () => {
    await open(base({ foreignEntries: [EURO], transactions: [] }));
    await go("Currency");
    expect(within(screen.getByRole("region", { name: "EUR cash" })).getAllByText(EDIT).length).toBeGreaterThan(0);
  });
});

it("a 0 that was typed is a 0: paid off and achieved, as before", async () => {
  await open(base({ debts: [{ ...LOAN, openingBalance: 0, balance: 0 }], goals: [{ ...BIKE, targetAmount: 0 }] }));
  await go("Debts");
  expect(body()).toMatch(/Paid off/);
  expect(body()).not.toContain(EDIT);
  await go("Goals");
  expect(body()).toMatch(/achieved/);
  await go("Projections");
  expect(steps()).toContain("2. Debt: already there");
  expect(steps()).toContain("3. Goals: already there");
  expect(steps()).not.toMatch(/amount missing/);
});
