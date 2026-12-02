// TODO 150 (AUDIT 2.4.201), on the real Home: a net worth that isn't a number is never stored as its month's. The month's
// snapshot compared with it, which never equals itself, so it was saved again after every save, without end. TODO 152, PR A:
// a figure stored missing counts as nothing in a sum, so only an entry in memory can still make one (no form can).
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.invalid", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn() }));
let given: LocalFinancials;
let saves: LocalFinancials[] = [];
vi.mock("../lib/localData", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/localData")>()),
  loadData: vi.fn(async () => given), saveData: vi.fn(async (d: LocalFinancials) => { saves.push(d); }),
}));
// The test's own safety: the loop never lets go of the page, so it's cut here.
let worked = 0;
vi.mock("../lib/computeDashboard", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/computeDashboard")>();
  return { ...actual, computeDashboard: (d: LocalFinancials) => { if (++worked > 300) throw new Error("worked out without end"); return actual.computeDashboard(d); } };
});
vi.mock("../lib/syncSeen", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/syncSeen")>()), saveSeen: async () => {}, loadSeen: async () => null }));
vi.mock("../lib/syncService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/syncService")>()),
  fetchAndMerge: vi.fn(async () => ({ ok: true, skipped: true })), pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })),
  pushToServer: vi.fn(async () => ({ ok: true, syncedAt: "2026-12-01T09:01:00.000Z" })), hasAutoPulled: () => true, markAutoPulled: vi.fn(), checkEmailExists: vi.fn(async () => true),
}));

import Home from "./page";
import { DEFAULT_DATA } from "../lib/localData";

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-01T10:00:00") }); localStorage.clear(); saves = []; worked = 0; });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });
// With no income: with one, the Overview itself stops on such a net worth (it names a tier).
const account = (o: object) => ({ ...DEFAULT_DATA, lbpRate: 89_500, syncChoice: { enabled: false, decidedAt: "2026-01-01T12:00:00.000Z" }, emergencyFundBalance: 500, emergencyFundOpeningBalance: 500, netWorthHistory: [{ ym: "2026-11", value: 480 }], ...o }) as unknown as LocalFinancials;
const WALLET = { id: "b1", name: "Wallet", paymentMethod: "cash", currency: "USD", startingBalance: 300, startingDate: "2026-11-01" };
/** A cash entry whose amount isn't a number, in memory: the wallet's figure, and so net worth, isn't one. */
const spent = (amount: number) => ({ trackedBalances: [WALLET], transactions: [{ id: "x1", amount, currency: "USD", bucket: "WANTS", description: "Tea", date: "2026-11-25", paymentMethod: "cash", createdAt: "2026-11-25T09:00:00.000Z" }] });
async function open(d: LocalFinancials) {
  given = d;
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 4000 });
  await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
}

it.each([["not a number", NaN], ["infinity", Infinity]])("%s: saved a few times at most; the entry is left out (TODO 152, PR B), so the month is stored with the figure without it", async (_w, value) => {
  await open(account(spent(value)));
  expect(saves.length).toBeLessThan(5);
  expect(saves.at(-1)!.netWorthHistory).toEqual([{ ym: "2026-11", value: 480 }, expect.objectContaining({ ym: "2026-12", value: 800 })]);
});

it("the other figures of that snapshot are still kept", async () => {
  await open(account(spent(NaN)));
  expect(saves.at(-1)!.lbpRateHistory).toMatchObject([{ ym: "2026-12", value: 89_500 }]);
});

it("a month already stored without a figure takes the real one when there is one", async () => {
  await open(account({ netWorthHistory: [{ ym: "2026-12", value: null }] }));
  expect(saves.at(-1)!.netWorthHistory).toMatchObject([{ ym: "2026-12", value: 500 }]);
});

it("a real one is stored, as before", async () => {
  await open(account({}));
  expect(saves.at(-1)!.netWorthHistory).toMatchObject([{ ym: "2026-11", value: 480 }, { ym: "2026-12", value: 500 }]);
});
