// TODO 152, PR B3b (owner, 2026-12-03: the revised B3 plan, approved), on the real Home. The month's snapshot, its only
// writer, stores this month's figure with its mark: the names of the entries net worth leaves out (N1, as its line reads),
// `[]` when none (addition 2: an updated build always writes the key, so a row without it was written by an older build or
// before B3b). Rewritten whenever the figure or the list changes: fixed within the month, the list empties and the figure
// moves (N2). A past month is never rewritten. A row whose own figure is missing still makes the month a gap, with no mark
// (addition 4). Overview's and Journey's charts say each incomplete month in a line under them (N4), with up to three names
// (addition 3). A goal at its target with an entry left out says what to fix, not "$0.00/mo" (owner, 2026-12-03).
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
// As page.month-missing's: a write after every save never lets go of the page, so it's cut here, and React's reports muted.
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

const AT = "2026-11-20T09:00:00.000Z";
const OFF = { enabled: false, decidedAt: AT };
const CAR = { id: "g1", name: "Car fund", emoji: "🚗", targetAmount: 1000, openingAmount: 1000, currentAmount: 1000, currency: "USD", targetDate: "2027-06-01", createdAt: AT };
const tx = (o: object) => ({ currency: "USD", bucket: "SAVINGS", paymentMethod: "card", createdAt: AT, updatedAt: AT, ...o });
const TOPUP = tx({ id: "x1", amount: null, description: "Top-up", date: "2026-12-02", goalId: "g1" });
const OAR = tx({ id: "x2", amount: null, description: "Oar", date: "2026-12-03", goalId: "g1" });
const NOV = { ym: "2026-11", value: 480, at: AT };
const account = (o: object = {}) => ({ ...DEFAULT_DATA, income: 3000, syncChoice: OFF, emergencyFundBalance: 500, emergencyFundOpeningBalance: 500, recurringModelNoticeSeen: true, goals: [CAR], netWorthHistory: [NOV], ...o }) as unknown as LocalFinancials;
beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-04T10:00:00") }); localStorage.clear(); saves = []; worked = 0; });
afterEach(() => { cleanup(); vi.useRealTimers(); muted?.mockRestore(); muted = null; });
async function open(d: LocalFinancials) {
  given = d;
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 4000 });
  await act(async () => { await vi.advanceTimersByTimeAsync(800); });
}
const month = (ym: string) => saves.at(-1)?.netWorthHistory.find((m) => m.ym === ym);
const body = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

it("N1: an entry left out of net worth: December stored with its figure and the entry's name", async () => {
  await open(account({ transactions: [TOPUP] }));
  expect(month("2026-12")).toMatchObject({ ym: "2026-12", value: 1500, leftOut: ["Top-up (02/12/2026)"] });
});

it("addition 2: nothing left out: December stored with an empty list (the key always written)", async () => {
  await open(account());
  expect(month("2026-12")).toMatchObject({ value: 1500, leftOut: [] });
});

it("addition 2: December stored before B3b (no key), same figure: given the key", async () => {
  await open(account({ netWorthHistory: [NOV, { ym: "2026-12", value: 1500, at: AT }] }));
  expect(month("2026-12")).toMatchObject({ value: 1500, leftOut: [] });
});

it("N2: fixed within the month: the list empties and the figure takes the amount", async () => {
  await open(account({ transactions: [{ ...TOPUP, amount: 25 }], netWorthHistory: [NOV, { ym: "2026-12", value: 1500, at: AT, leftOut: ["Top-up (02/12/2026)"] }] }));
  expect(month("2026-12")).toMatchObject({ value: 1525, leftOut: [] });
});

it("N2: a second entry left out: the list grows, the figure as it was", async () => {
  await open(account({ transactions: [TOPUP, OAR], netWorthHistory: [NOV, { ym: "2026-12", value: 1500, at: AT, leftOut: ["Top-up (02/12/2026)"] }] }));
  expect(month("2026-12")).toMatchObject({ value: 1500, leftOut: ["Top-up (02/12/2026)", "Oar (03/12/2026)"] });
});

it("N2: a past month is never rewritten, marked or not, with or without the key", async () => {
  const OCT = { ym: "2026-10", value: 300, at: AT, leftOut: ["Gum (01/10/2026)"] };
  await open(account({ transactions: [], netWorthHistory: [OCT, NOV] }));
  expect(month("2026-10")).toEqual(OCT);
  expect(month("2026-11")).toEqual(NOV);
});

it("addition 4: a row's own figure missing and an entry left out: a gap, no mark", async () => {
  await open(account({ transactions: [TOPUP], assets: [{ id: "a1", name: "Car", value: null, currency: "USD", createdAt: AT }] }));
  expect(month("2026-12")).toEqual({ ym: "2026-12", value: null, at: expect.any(String) });
});

it("written once: a few saves at most, never again after every save", async () => {
  await open(account({ transactions: [TOPUP] }));
  await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
  expect(saves.length).toBeLessThan(5);
  expect(month("2026-12")).toMatchObject({ leftOut: ["Top-up (02/12/2026)"] });
});

it("N4: Overview says each incomplete month under the chart, up to three names; this month's too", async () => {
  const names = ["A (01/11/2026)", "B (02/11/2026)", "C (03/11/2026)", "D (04/11/2026)", "E (05/11/2026)"];
  await open(account({ transactions: [TOPUP], netWorthHistory: [{ ...NOV, leftOut: names }] }));
  expect(body()).toContain("Nov 2026 is incomplete. Not counted, amount missing: A (01/11/2026), B (02/11/2026), C (03/11/2026) and 2 more.");
  expect(body()).toContain("Dec 2026 is incomplete. Not counted, amount missing: Top-up (02/12/2026).");
});

it("N4: Journey says it too; a month stored before B3b, or with an empty list, says nothing", async () => {
  await open(account({ netWorthHistory: [{ ym: "2026-09", value: 100, at: AT }, { ym: "2026-10", value: 200, at: AT, leftOut: [] }, { ...NOV, leftOut: ["Gum (01/11/2026)"] }] }));
  fireEvent.click(screen.getAllByRole("button", { name: "Journey" })[0]);
  await act(async () => { await vi.advanceTimersByTimeAsync(400); });
  expect(body()).toContain("Nov 2026 is incomplete. Not counted, amount missing: Gum (01/11/2026).");
  expect(body()).not.toMatch(/(Sep|Oct|Dec) 2026 is incomplete/);
});

it("the goal's line (owner): what to fix, never \"$0.00/mo\", on Overview and on Goals; the plural for two", async () => {
  await open(account({ transactions: [TOPUP] }));
  expect(body()).toContain("Amount missing on Top-up (02/12/2026). Fix it to confirm this goal.");
  expect(body()).not.toMatch(/\$0\.00\/mo keeps this on schedule/);
  cleanup(); saves = []; worked = 0;
  await open(account({ transactions: [TOPUP, OAR] }));
  fireEvent.click(screen.getAllByRole("button", { name: "Goals" })[0]);
  await act(async () => { await vi.advanceTimersByTimeAsync(400); });
  expect(body()).toContain("Amounts missing on Top-up (02/12/2026) and Oar (03/12/2026). Fix them to confirm this goal.");
  expect(body()).not.toMatch(/\$0\.00\/mo needed/);
});

it("a goal short of its target with an entry left out keeps its monthly figure (only the $0.00 line is replaced)", async () => {
  await open(account({ goals: [{ ...CAR, openingAmount: 400, currentAmount: 400 }], transactions: [TOPUP] }));
  expect(body()).toMatch(/\$[1-9][\d,.]*\/mo keeps this on schedule/);
  expect(body()).not.toContain("Fix it to confirm this goal.");
});
