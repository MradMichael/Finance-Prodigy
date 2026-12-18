// TODO 152, PR B3a (owner, 2026-12-03: the revised B3 plan, approved), on the real Home. An entry whose amount is missing is
// left out of every figure (PR B); each figure it's left out of names it, in B2's words: a goal's saved figure (Goals, My
// Finances, Overview, Projections), a tracked balance's expected figure (Balance Check, with E3's sentence at its Update
// and its close row), this month's figures (M1: Overview's This month, budget and cash flow; Budget; Categories;
// Transactions; Statistics; the monthly report), a trip and a currency's foreign cash. A goal at its target with an entry
// left out is neither achieved nor 100%, and Projections says "amount missing" where it said "Already there". N5: Journey
// names its base when it isn't the first tracked month, and compares nothing while this month leaves an entry out (C1).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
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
/** 2.4.143 Fix A: the close button names the cycle that just ended ("Close 27 Oct – 26 Nov"). */
const CLOSE_BUTTON = /^Close (?!cycle$|the cycle )/;

const AT = "2026-11-20T09:00:00.000Z";
const tx = (o: object) => ({ currency: "USD", bucket: "NEEDS", paymentMethod: "card", cardId: "c9", createdAt: AT, updatedAt: AT, ...o });
const CAR = { id: "g1", name: "Car fund", emoji: "🚗", targetAmount: 1000, openingAmount: 1000, currentAmount: 1000, currency: "USD", targetDate: "2027-06-01", createdAt: AT };
const TOPUP = tx({ id: "x1", amount: null, bucket: "SAVINGS", description: "Top-up", date: "2026-12-02", goalId: "g1" });
const WALLET = { id: "b1", name: "Wallet", paymentMethod: "cash", startingBalance: 200, startingDate: "2026-11-01", startingAt: "2026-11-01T08:00:00.000Z", currency: "USD", createdAt: AT };
const SNACK = tx({ id: "x2", amount: null, description: "Snack", date: "2026-12-03", paymentMethod: "cash", cardId: undefined });
const TRIP = { id: "t1", name: "Rome", startDate: "2026-12-01", endDate: "2026-12-10", budgetUSD: 500, createdAt: AT, updatedAt: AT };
const TAXI = tx({ id: "x3", amount: null, bucket: "WANTS", description: "Taxi", date: "2026-12-05", tripId: "t1" });
const MUSEUM = { id: "f1", kind: "spend", code: "EUR", amount: null, date: "2026-12-06", description: "Museum", tripId: "t1", createdAt: AT, updatedAt: AT };
const EUROS = { id: "f2", kind: "in", code: "EUR", amount: 100, date: "2026-12-01", description: "Had", createdAt: AT, updatedAt: AT };
const line = (...n: string[]) => `Not counted, amount missing: ${n.length === 1 ? n[0] : `${n.slice(0, -1).join(", ")} and ${n.at(-1)}`}.`;
const ON_GOAL = line("Top-up (02/12/2026)");
const ON_WALLET = line("Snack (03/12/2026)");
const ON_MONTH = line("Top-up (02/12/2026)", "Snack (03/12/2026)", "Taxi (05/12/2026)");
const ON_WORTH = line("Top-up (02/12/2026)", "Snack (03/12/2026)");
const FIX_SNACK = "Fix the missing amount on Snack (03/12/2026) first. A figure typed now will be off by that amount once it's fixed.";
const base = (o: object = {}) => ({
  ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, syncChoice: { enabled: false, decidedAt: AT }, recurringModelNoticeSeen: true,
  emergencyFundBalance: 100_000, emergencyFundOpeningBalance: 100_000,
  goals: [CAR], trackedBalances: [WALLET], trips: [TRIP], foreignEntries: [MUSEUM, EUROS], transactions: [TOPUP, SNACK, TAXI], ...o,
}) as unknown as LocalFinancials;
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open(d: LocalFinancials) {
  given = d;
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 4000 });
  await pass(500);
}
const go = async (name: string) => { fireEvent.click(screen.getAllByRole("button", { name })[0]); await pass(350); };
const body = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const count = (s: string) => body().split(s).length - 1;
const cardOf = (name: string, sel: string, has: RegExp) => screen.getAllByText(new RegExp(name)).map((e) => e.closest<HTMLElement>(sel)).find((c) => c && has.test(c.textContent ?? ""))!;

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-04T10:00:00") }); localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("1. a goal at its target, an entry feeding it left out", () => {
  it("Overview: its card names the entry, reads 99%, and isn't achieved", async () => {
    await open(base());
    const card = cardOf("Car fund", "div.rounded-xl", /of \$/);
    expect(card.textContent).toContain(ON_GOAL);
    expect(card.textContent).toContain("99%");
    expect(card.textContent).not.toContain("achieved!");
  });
  it("Goals: its card names it and isn't achieved; the line under the goals names it", async () => {
    await open(base());
    await go("Goals");
    const card = cardOf("Car fund", "div.rounded-2xl", /pace|achieved/);
    expect(card.textContent).toContain(ON_GOAL);
    expect(card.textContent).not.toContain("achieved!");
    expect(count(ON_GOAL)).toBe(2);
  });
  it("My Finances' goals: the row names it, reads 99%, its bar at 99%", async () => {
    await open(base());
    await go("My Finances");
    fireEvent.click(screen.getAllByRole("button", { name: /Manage/ })[0]); await pass(80);
    fireEvent.click(screen.getAllByRole("button", { name: /🎯\s*Goals/ }).at(-1)!); await pass(80);
    const row = cardOf("Car fund", "div.rounded-xl", /99%/);
    expect(row.textContent).toContain(ON_GOAL);
    expect([...row.querySelectorAll<HTMLElement>("div.h-full.rounded-full")].map((b) => b.style.width)).toEqual(["99%"]);
  });
  it("Projections: the goal's row and the goals step say \"amount missing\", never \"Already there\"", async () => {
    await open(base());
    await go("Projections");
    const row = cardOf("Car fund", "div.rounded-xl", /% saved/);
    expect(row.textContent).toContain("amount missing");
    expect(row.textContent).not.toContain("Already there");
    const steps = [...document.querySelectorAll("span")].find((s) => /^3\. Goals: /.test(s.textContent ?? ""))?.parentElement?.textContent ?? "";
    expect(steps).toContain("3. Goals: amount missing");
  });
  it("with the amount typed: achieved and \"Already there\", as before", async () => {
    await open(base({ transactions: [{ ...TOPUP, amount: 0 }] }));
    expect(cardOf("Car fund", "div.rounded-xl", /of \$|achieved/).textContent).toContain("achieved!");
    expect(body()).not.toContain(ON_GOAL);
  });
});

describe("2. a tracked balance, an entry that moves it left out", () => {
  it("Balance Check: under Expected now, the line and E3's sentence; the box is described by them", async () => {
    await open(base());
    await go("Balance Check");
    const lines = document.getElementById("wallet-left-out-b1")!;
    expect(lines.textContent).toContain(ON_WALLET);
    expect(lines.textContent).toContain(FIX_SNACK);
    expect(lines.parentElement!.querySelector("input")!.getAttribute("aria-describedby")).toBe("wallet-left-out-b1");
  });
  it("closing a cycle: Wallet's row names it, with E3's sentence", async () => {
    // 2.4.143 Fix A: the button closes the cycle that has ended, so the clock moves to January and December is the one closed.
    vi.setSystemTime(new Date("2027-01-04T10:00:00"));
    await open(base());
    await go("Balance Check");
    fireEvent.click(screen.getAllByRole("button", { name: CLOSE_BUTTON })[0]); await pass(80);
    const row = document.getElementById("close-amt-b1")!.closest<HTMLElement>("div.rounded-xl")!;
    expect(row.textContent).toContain(ON_WALLET);
    expect(row.textContent).toContain(FIX_SNACK);
  });
  it("Overview: net worth names the goal's entry and the wallet's", async () => {
    await open(base());
    expect(body()).toContain(ON_WORTH);
  });
});

describe("3. this month's figures (M1)", () => {
  it("Overview: under This month, the budget and the cash-flow chart", async () => {
    await open(base());
    expect(count(ON_MONTH)).toBe(3);
  });
  it("Budget, Categories, Transactions, Statistics and the monthly report each name them", async () => {
    await open(base());
    for (const s of ["Budget", "Categories", "Transactions", "Statistics", "Monthly report"]) {
      await go(s);
      expect(body(), s).toContain(ON_MONTH);
    }
  });
});

describe("4. a trip and foreign cash", () => {
  it("Trips: Rome names its entry and its euro spend", async () => {
    await open(base());
    await go("Trips");
    expect(document.getElementById("trip-card-t1")!.textContent).toContain(line("Taxi (05/12/2026)", "Museum (06/12/2026)"));
  });
  it("Currency: the euro balance names Museum; holdings name the goal's and the wallet's entries", async () => {
    await open(base());
    await go("Currency");
    expect(screen.getByRole("region", { name: "EUR cash" }).textContent).toContain(line("Museum (06/12/2026)"));
    expect(body()).toContain(ON_WORTH);
  });
});

describe("N5: Journey", () => {
  const M = (ym: string, value: number, leftOut?: string[]) => ({ ym, value, ...(leftOut ? { leftOut } : {}) });
  const quiet = { goals: [], trackedBalances: [], transactions: [] };
  it("the first tracked month marked: the first complete one, named", async () => {
    await open(base({ ...quiet, netWorthHistory: [M("2026-08", 50, ["Gum (01/08/2026)"]), M("2026-09", 100)] }));
    await go("Journey");
    expect(body()).toMatch(/In September, your first complete month, you were at \$100\. Today you're at \$[\d,]+\./);
    expect(body()).toMatch(/That's up \$[\d,]+ since September, real progress worth noticing\./);
  });
  it("the first tracked month complete: as today", async () => {
    await open(base({ ...quiet, netWorthHistory: [M("2026-09", 100), M("2026-11", 200)] }));
    await go("Journey");
    expect(body()).toMatch(/You started at \$100\. Today you're at/);
    expect(body()).toContain("since your first tracked month");
  });
  it("C1: this month leaves an entry out: no comparison", async () => {
    await open(base({ goals: [], trips: [], transactions: [SNACK], netWorthHistory: [M("2026-09", 100)] }));
    await go("Journey");
    expect(body()).toMatch(/Right now your net worth is \$[\d,]+\./);
    expect(body()).not.toMatch(/You started at|your first complete month|since your first tracked month|today's starting line/);
    expect(body()).toContain(ON_WALLET);
  });
});
