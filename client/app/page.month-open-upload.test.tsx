// TODO 152 (the owner's question, 2026-12-02): does opening ESSA in a new month write the month's snapshot, and does that
// write upload? Yes: the first open in a new calendar month (or a new payday cycle) writes that month's net worth, income,
// rate and budget split, and, with backup on, uploads them 2.5 seconds later, with no change made by the person. Opening again
// with nothing different writes nothing and uploads nothing. With backup off, nothing is uploaded.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.invalid", name: "U One" };
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn() }));
let given: LocalFinancials;
let saves: LocalFinancials[] = [];
vi.mock("../lib/localData", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/localData")>()),
  loadData: vi.fn(async () => given), saveData: vi.fn(async (d: LocalFinancials) => { saves.push(d); }),
}));
vi.mock("../lib/syncSeen", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/syncSeen")>()), saveSeen: async () => {}, loadSeen: async () => null }));
const push = vi.fn(async () => ({ ok: true, syncedAt: "2026-12-01T09:01:00.000Z" }));
vi.mock("../lib/syncService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/syncService")>()),
  fetchAndMerge: vi.fn(async () => ({ ok: true, skipped: true })), pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })),
  pushToServer: (...a: unknown[]) => push(...(a as [])), hasAutoPulled: () => true, markAutoPulled: vi.fn(), checkEmailExists: vi.fn(async () => true),
}));

import Home from "./page";
import { DEFAULT_DATA } from "../lib/localData";
import { computeDashboard } from "../lib/computeDashboard";

const ON = { enabled: true, decidedAt: "2026-01-01T12:00:00.000Z" };
beforeEach(() => { localStorage.clear(); saves = []; push.mockClear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
/** November's snapshot written, as a device that last opened ESSA in November holds it. */
function november(o: Partial<LocalFinancials> = {}): LocalFinancials {
  const base = { ...DEFAULT_DATA, income: 3000, syncChoice: ON, emergencyFundBalance: 500, emergencyFundOpeningBalance: 500, ...o } as LocalFinancials;
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-11-30T21:00:00") });
  const dash = computeDashboard(base);
  return { ...base, netWorthHistory: [{ ym: "2026-11", value: dash.netWorth.total }], incomeHistory: [{ ym: "2026-11", value: 3000 }], lbpRateHistory: [{ ym: "2026-11", value: base.lbpRate }], budgetRuleHistory: [{ ym: "2026-11", ...dash.budgetTargetPct }] } as LocalFinancials;
}
async function openAt(at: string, d: LocalFinancials) {
  given = d;
  vi.setSystemTime(new Date(at));
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 4000 });
  await act(async () => { await vi.advanceTimersByTimeAsync(3500); });
}

it("the first open in December, with no change: December is written, and uploaded 2.5 seconds later", async () => {
  await openAt("2026-12-01T23:30:00", november());
  expect(saves).toHaveLength(1);
  expect(saves[0].netWorthHistory.map((m) => m.ym)).toEqual(["2026-11", "2026-12"]);
  expect(push).toHaveBeenCalledTimes(1);
  expect((push.mock.calls[0] as unknown[])[1]).toBe(saves[0]);
});

it("opening again in December with nothing different: nothing written, nothing uploaded", async () => {
  const d = november();
  await openAt("2026-12-01T23:30:00", d);
  const written = saves[0];
  cleanup(); saves = []; push.mockClear();
  await openAt("2026-12-02T07:30:00", written);
  expect(saves).toEqual([]);
  expect(push).not.toHaveBeenCalled();
});

it("with backup off: written, never uploaded", async () => {
  await openAt("2026-12-01T23:30:00", november({ syncChoice: { enabled: false, decidedAt: "2026-01-01T12:00:00.000Z" } }));
  expect(saves).toHaveLength(1);
  expect(push).not.toHaveBeenCalled();
});
