// TODO 150 (AUDIT 2.4.201) and TODO 152, PR A (AUDIT 2.4.203), on the real Home: an account stored with empty figures (JSON
// keeps not-a-number as null) opens on every screen, each list shows its row and can remove it, and nothing is saved for a
// row unless it's edited: opening ESSA, whose month's snapshot saves the whole account, stores every row as it was.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, within } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.invalid", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn() }));
let saves = 0;
vi.mock("../lib/localData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/localData")>();
  return { ...actual, saveData: (d: LocalFinancials, u: string) => { saves++; return actual.saveData(d, u); } };
});
vi.mock("../lib/syncService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/syncService")>()),
  fetchAndMerge: vi.fn(async () => ({ ok: true, skipped: true })), pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })),
  pushToServer: vi.fn(async () => ({ ok: true, syncedAt: "2026-12-01T09:01:00.000Z" })), hasAutoPulled: () => true, markAutoPulled: vi.fn(),
  checkEmailExists: vi.fn(async () => true),
}));

import Home from "./page";
import { DEFAULT_DATA } from "../lib/localData";
import { activateSessionKey, encryptJSON, decryptJSON } from "../lib/crypto";

const AT = "2026-11-20T09:00:00.000Z";
const LISTS = {
  assets: [{ id: "a1", name: "Amber car", value: null, currency: "USD", createdAt: AT }, { id: "a2", name: "Lira flat", value: null, currency: "LBP", createdAt: AT }],
  debts: [{ id: "d1", name: "Birch loan", openingBalance: null, balance: null, apr: null, minPayment: null, currency: "USD", createdAt: AT }],
  goals: [{ id: "g1", name: "Cedar bike", emoji: "B", targetAmount: null, currentAmount: null, openingAmount: 100, currency: "USD", targetDate: "2027-03-01", createdAt: AT }],
  recurring: [{ id: "r1", name: "Dune rent", emoji: "R", amount: null, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-06-15", endDate: null, totalAmount: null, createdAt: AT }],
  trackedBalances: [{ id: "b1", name: "Elm wallet", paymentMethod: "cash", currency: "USD", startingBalance: null, startingDate: "2026-11-01" }],
  trips: [{ id: "t1", name: "Fir trip", startDate: "2026-11-28", endDate: "2026-12-05", budgetUSD: null, createdAt: AT, updatedAt: AT }],
  transactions: [{ id: "x1", amount: null, currency: "LBP", lbpRateAtEntry: 89_500, bucket: "WANTS", description: "Gum", date: "2026-12-01", paymentMethod: "cash", tripId: "t1", createdAt: AT, updatedAt: AT }],
  wishlist: [{ id: "w1", name: "Hazel stool", emoji: "W", price: null, currency: "LBP", priority: "low", createdAt: AT, updatedAt: AT }],
  netWorthHistory: [{ ym: "2026-10", value: 400 }, { ym: "2026-11", value: null }],
};
const ACCOUNT = { ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: false, decidedAt: AT }, lbpRate: 89_500, emergencyFundBalance: 500, emergencyFundOpeningBalance: 500, recurringModelNoticeSeen: true, ...LISTS };
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open() {
  localStorage.setItem("essa_data_u1", await encryptJSON(JSON.stringify(ACCOUNT)));
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 4000 });
  await pass(600);
}
const stored = async () => JSON.parse(await decryptJSON(localStorage.getItem("essa_data_u1")!)) as Record<string, unknown>;
/** What is stored, once it is what it should be (the cipher takes a moment of its own). */
const storedIs = (check: (d: Record<string, unknown> & LocalFinancials) => void) =>
  vi.waitFor(async () => check((await stored()) as Record<string, unknown> & LocalFinancials), { timeout: 3000, interval: 40 });
const go = async (name: string) => { fireEvent.click(screen.getAllByRole("button", { name })[0]); await pass(400); };
async function section(name: RegExp) {
  await open();
  await go("My Finances");
  fireEvent.click(screen.getAllByRole("button", { name: /Manage/ })[0]); await pass(100);
  fireEvent.click(screen.getAllByRole("button", { name })[0]); await pass(100);
}
const asStored = (k: keyof typeof LISTS) => JSON.stringify(LISTS[k]);

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-01T10:00:00") });
  localStorage.clear(); sessionStorage.clear(); activateSessionKey(new Uint8Array(32).fill(7));
  saves = 0;
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const SCREENS = ["Overview", "Budget", "Setup", "My Finances", "Transactions", "Categories", "Goals", "Wishlist", "Debts", "Recurring", "Projections", "Statistics", "Journey", "Currency", "Trips", "Balance Check"];
it("opens, and every screen too, with no \"NaN\"", async () => {
  await open();
  for (const s of SCREENS) {
    await go(s);
    expect([s, screen.getAllByRole("button", { name: s })[0].getAttribute("aria-current")]).toEqual([s, "page"]);
    expect([s, /NaN|undefined|Infinity|Something went wrong/.exec(document.body.textContent ?? "")?.[0] ?? "fine"]).toEqual([s, "fine"]);
  }
  expect(saves).toBeLessThan(5);
}, 60_000);

describe("opening saves the account (the month's snapshot), and every row is stored as it was", () => {
  it("each list, as text", async () => {
    await open();
    await storedIs((d) => expect(d.netWorthHistory.map((m) => m.ym)).toContain("2026-12"));
    const d = await stored();
    for (const k of Object.keys(LISTS).filter((k) => k !== "netWorthHistory") as (keyof typeof LISTS)[]) expect([k, JSON.stringify(d[k])]).toEqual([k, asStored(k)]);
  });
  it("the month that had no figure is still stored; this month's is added, as missing while a figure net worth counts is (TODO 152, PR B, M5)", async () => {
    await open();
    await storedIs((d) => expect(d.netWorthHistory).toMatchObject([{ ym: "2026-10", value: 400 }, { ym: "2026-11", value: null }, { ym: "2026-12", value: null }]));
  });
  it("another change, then a second open: the same", async () => {
    await open();
    await go("Setup");
    fireEvent.change(document.getElementById("setup-income")!, { target: { value: "3100" } });
    await pass(300);
    await storedIs((d) => expect(d.income).toBe(3100));
    const d = await stored();
    for (const k of ["assets", "debts", "goals", "recurring", "trackedBalances"] as const) expect([k, JSON.stringify(d[k])]).toEqual([k, asStored(k)]);
  });
});

it("nothing asks whether Dune rent is paid, so there's no \"Yes\" that would write an entry for it", async () => {
  await open();
  await pass(2000);
  expect(document.body.textContent).not.toMatch(/Dune rent[^?]*Is it paid\?/);
  expect(screen.queryByRole("button", { name: /Yes, it's paid/ })).toBeNull();
  await storedIs((d) => expect(d.transactions).toHaveLength(1));
});

describe("each list shows its row, and removes it; the others stay as stored", () => {
  it("Other Assets: \"Amount missing\", never $0", async () => {
    await section(/Other Assets/);
    const row = (name: string) => screen.getByText(name).closest<HTMLElement>("div.rounded-xl")!;
    expect(row("Amber car").textContent).toContain("Amount missing");
    expect(row("Lira flat").textContent).toContain("Amount missing");
    expect(row("Amber car").textContent).not.toMatch(/\$0|L£0/);
    fireEvent.click(within(row("Amber car")).getByRole("button", { name: "Remove" }));
    await pass(300);
    await storedIs((d) => expect(d.assets.map((a) => a.id)).toEqual(["a2"]));
    expect(JSON.stringify((await stored()).assets)).toBe(JSON.stringify([LISTS.assets[1]]));
  });
  it.each([
    ["Debts", /💳\s*Debts/, "Birch loan", "Delete debt", "debts"],
    ["Goals", /🎯\s*Goals/, "Cedar bike", "Delete goal", "goals"],
    ["Recurring Payments", /Recurring Payments/, "Dune rent", "Delete recurring payment", "recurring"],
  ] as const)("%s", async (_s, name, row, remove, list) => {
    await section(name);
    expect(screen.getAllByText(new RegExp(row)).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/NaN|null|undefined/);
    fireEvent.click(screen.getAllByRole("button", { name: remove })[0]);
    await pass(300);
    await storedIs((d) => expect(d[list]).toEqual([]));
    expect(JSON.stringify((await stored()).assets)).toBe(asStored("assets"));
  });
  it("Balance Check", async () => {
    await open();
    await go("Balance Check");
    expect(screen.getAllByText(/Elm wallet/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole("button", { name: /Remove/ })[0]);
    await pass(300);
    await storedIs((d) => expect(d.trackedBalances).toEqual([]));
  });
});

describe("and its Edit opens with the box empty", () => {
  it.each([
    ["Debts", /Edit debt/, "edit-debt-name", "Birch loan", "edit-debt-balance"],
    ["Goals", /Edit goal/, "edit-goal-name", "Cedar bike", "edit-goal-target"],
    ["Recurring", /Edit recurring payment/, "edit-rec-name", "Dune rent", "edit-rec-amount"],
  ])("%s", async (screenName, button, field, name, figure) => {
    await open();
    await go(screenName);
    fireEvent.click(screen.getAllByRole("button", { name: button })[0]); await pass(200);
    expect((document.getElementById(field) as HTMLInputElement).value).toBe(name);
    expect((document.getElementById(figure) as HTMLInputElement).value).toBe("");
    expect([...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input')].map((i) => i.value).filter((v) => /NaN|null|undefined/.test(v))).toEqual([]);
  });
});
