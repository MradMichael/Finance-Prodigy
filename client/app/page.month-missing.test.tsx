// TODO 152, PR B, M5 (owner, 2026-12-02: "not stored until fixed (gap)"). While a figure net worth counts is missing (an asset's
// value, a debt's balance, a tracked balance, a goal's saved figure), the month's net worth is stored as missing (null), never
// as a total short of it; the chart and "last month" skip it. Once the row is fixed in the same month, the month gets its
// figure. A month that ends with it missing stays a gap. A goal's missing target, or a recurring amount, isn't in net worth.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act, fireEvent } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.invalid", name: "U One" };
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn() }));
let given: LocalFinancials;
let saves: LocalFinancials[] = [];
vi.mock("../lib/localData", async (o) => ({ ...(await o<typeof import("../lib/localData")>()), loadData: vi.fn(async () => given), saveData: vi.fn(async (d: LocalFinancials) => { saves.push(d); }) }));
vi.mock("../lib/syncSeen", async (o) => ({ ...(await o<typeof import("../lib/syncSeen")>()), saveSeen: async () => {}, loadSeen: async () => null }));
vi.mock("../lib/syncService", async (o) => ({
  ...(await o<typeof import("../lib/syncService")>()),
  fetchAndMerge: vi.fn(async () => ({ ok: true, skipped: true })), pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })),
  pushToServer: vi.fn(async () => ({ ok: true, syncedAt: "x" })), hasAutoPulled: () => true, markAutoPulled: vi.fn(), checkEmailExists: vi.fn(async () => true),
}));
// The test's own safety, as page.snapshot-not-a-number's: a write after every save never lets go of the page, so it's cut here.
// Once it's cut, React's report of each throw is muted: hundreds of them, captured, kept the run from ending.
let worked = 0;
let muted: { mockRestore: () => void } | null = null;
vi.mock("../lib/computeDashboard", async (o) => {
  const actual = await o<typeof import("../lib/computeDashboard")>();
  return {
    ...actual,
    computeDashboard: (d: LocalFinancials) => {
      if (++worked > 300) { muted ??= vi.spyOn(console, "error").mockImplementation(() => {}); throw new Error("worked out without end"); }
      return actual.computeDashboard(d);
    },
  };
});
import Home from "./page";
import { DEFAULT_DATA } from "../lib/localData";
import { computeDashboard } from "../lib/computeDashboard";

const AT = "2026-11-20T09:00:00.000Z";
const OFF = { enabled: false, decidedAt: AT };
const NOV = { ym: "2026-11", value: 480 };
const account = (o: object) => ({ ...DEFAULT_DATA, income: 3000, syncChoice: OFF, emergencyFundBalance: 500, emergencyFundOpeningBalance: 500, recurringModelNoticeSeen: true, netWorthHistory: [NOV], ...o }) as unknown as LocalFinancials;
beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-02T10:00:00") }); localStorage.clear(); saves = []; worked = 0; });
afterEach(() => { cleanup(); vi.useRealTimers(); muted?.mockRestore(); muted = null; });
async function open(d: LocalFinancials) {
  given = d;
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 4000 });
  await act(async () => { await vi.advanceTimersByTimeAsync(800); });
}
const december = () => saves.at(-1)!.netWorthHistory.find((m) => m.ym === "2026-12");

it.each([
  ["an asset's value", { assets: [{ id: "a1", name: "Car", value: null, currency: "USD", createdAt: AT }] }],
  ["a debt's balance", { debts: [{ id: "d1", name: "Loan", openingBalance: null, balance: null, apr: 5, minPayment: 50, currency: "USD", createdAt: AT }] }],
  ["a tracked balance's figure", { trackedBalances: [{ id: "b1", name: "Wallet", paymentMethod: "cash", currency: "USD", startingBalance: null, startingDate: "2026-11-01" }] }],
  ["a goal's saved figure", { goals: [{ id: "g1", name: "Bike", emoji: "B", targetAmount: 900, currentAmount: null, currency: "USD", targetDate: "2027-03-01", createdAt: AT }] }],
])("%s missing: December is stored as missing, not short", async (_w, o) => {
  await open(account(o));
  expect(december()).toMatchObject({ ym: "2026-12", value: null });
  expect(saves.at(-1)!.netWorthHistory.find((m) => m.ym === "2026-11")).toEqual(NOV);
});

it("written once: a few saves at most, never again after every save", async () => {
  await open(account({ assets: [{ id: "a1", name: "Car", value: null, currency: "USD", createdAt: AT }] }));
  await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
  expect(saves.length).toBeLessThan(5);
  expect(december()).toMatchObject({ value: null });
});

it("a figure stored for the month already: replaced by missing while one is (the month's figure is its last)", async () => {
  await open(account({ netWorthHistory: [NOV, { ym: "2026-12", value: 500, at: AT }], assets: [{ id: "a1", name: "Car", value: null, currency: "USD", createdAt: AT }] }));
  expect(december()).toMatchObject({ value: null });
});

it("fixed in the same month: the month gets its figure", async () => {
  const fixed = account({ netWorthHistory: [NOV, { ym: "2026-12", value: null, at: AT }], assets: [{ id: "a1", name: "Car", value: 2000, currency: "USD", createdAt: AT }] });
  await open(fixed);
  expect(december()).toMatchObject({ value: 2500 });
});

it("a month that ended missing stays a gap: the chart and \"last month\" skip it", () => {
  vi.setSystemTime(new Date("2027-01-03T10:00:00"));
  const x = computeDashboard(account({ netWorthHistory: [NOV, { ym: "2026-12", value: null, at: AT }] }));
  expect(x.netWorthTrend.map((m) => m.ym)).toEqual(["2026-11", "2027-01"]);
});

it("this month isn't in the chart while a figure is missing (a gap, as stored)", () => {
  const x = computeDashboard(account({ assets: [{ id: "a1", name: "Car", value: null, currency: "USD", createdAt: AT }] }));
  expect(x.netWorthTrend.map((m) => m.ym)).toEqual(["2026-11"]);
});

it("Journey starts from the first month with a figure, never from a gap", async () => {
  await open(account({ netWorthHistory: [{ ym: "2026-10", value: null, at: AT }, NOV] }));
  fireEvent.click(screen.getAllByRole("button", { name: "Journey" })[0]);
  await act(async () => { await vi.advanceTimersByTimeAsync(400); });
  const text = (document.body.textContent ?? "").replace(/\s+/g, " ");
  // PR B3a (N5; owner, 2026-12-03): October, stored as a gap, is the first tracked month, so November, the first complete
  // one, is named ("In September, your first complete month, you were at $X.", the owner's sentence).
  expect(text).toMatch(/In November, your first complete month, you were at \$480\./);
  expect(text).not.toMatch(/started at Amount missing|You started at/);
});

it.each([
  ["a goal's target", { goals: [{ id: "g1", name: "Bike", emoji: "B", targetAmount: null, currentAmount: 0, openingAmount: 100, currency: "USD", targetDate: "2027-03-01", createdAt: AT }] }],
  ["a recurring amount", { recurring: [{ id: "r1", name: "Rent", emoji: "R", amount: null, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate: "2026-06-15", endDate: null, totalAmount: null, createdAt: AT }] }],
])("%s missing isn't in net worth: December gets its figure", async (_w, o) => {
  await open(account(o));
  expect(typeof december()?.value).toBe("number");
});
