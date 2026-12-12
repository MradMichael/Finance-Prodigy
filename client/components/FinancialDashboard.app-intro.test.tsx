// App plan item 8: the Overview carries the first-open note in the phone app, worded by this account's backup choice.
import { it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import FinancialDashboard from "./FinancialDashboard";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials } from "../lib/localData";
import { APP_INTRO } from "./AppFirstOpenNote";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));
vi.mock("../lib/auth", () => ({ getSession: () => ({ userId: "u1", email: "u1@example.test", name: "U One" }), getRecoveryTokenForSync: vi.fn(async () => null) }));

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "app");
  vi.stubEnv("NEXT_PUBLIC_ESSA_API_BASE", "https://api.example.invalid");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ exists: true }), { status: 200 })));
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function show(syncChoice?: LocalFinancials["syncChoice"]) {
  const data = { ...DEFAULT_DATA, ...(syncChoice ? { syncChoice } : {}) } as LocalFinancials;
  render(<FinancialDashboard data={computeDashboard(data)} financials={data} />);
}

it("undecided backup counts as off", () => {
  show(undefined);
  expect(screen.getByRole("region", { name: APP_INTRO.title }).textContent).toContain(APP_INTRO.off);
});

it("backup on", () => {
  show({ enabled: true, decidedAt: "2026-12-01T00:00:00.000Z" });
  expect(screen.getByRole("region", { name: APP_INTRO.title }).textContent).toContain(APP_INTRO.on);
});
