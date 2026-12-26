// Safari deletes a website's saved data after 7 days without a visit; Home's reminder came after 14
// (docs/plans/safari-seven-days.md). With backup off, a browser the rule covers now says so at once, then every 7 days.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import FinancialDashboard from "./FinancialDashboard";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials } from "../lib/localData";

const ROUTER = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const SESSION = { userId: "u1", email: "u1@example.test", name: "U One" };
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, getRecoveryTokenForSync: vi.fn(async () => null) }));

const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const CHROME = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const WARNING = "Safari can delete your ESSA data if you don't use ESSA for 7 days. Backup is off, so this is the only copy. Download one now, or turn on backup in Profile.";
const REMINDER = /^Backup is off, so your data is only on this device/;
const OFF = { enabled: false, decidedAt: "2026-09-28T12:00:00.000Z" };
const DAY = 86_400_000;

let createObjectURL: ReturnType<typeof vi.fn>;
const browser = (ua: string) => vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);
beforeEach(() => {
  localStorage.clear();
  ROUTER.push.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T09:00:00.000Z"));
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ exists: true }), { status: 200 })));
  createObjectURL = vi.fn(() => "blob:essa");
  Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
  browser(SAFARI);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function show(o: Partial<LocalFinancials> = {}) {
  cleanup();
  const data = { ...DEFAULT_DATA, income: 3000, syncChoice: OFF, ...o } as LocalFinancials;
  render(<FinancialDashboard data={computeDashboard(data)} financials={data} />);
}
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();

describe("Safari with backup off", () => {
  it("warns the first time there's something to lose, in place of the 14-day reminder", () => {
    show();
    expect(screen.getByText(WARNING)).toBeTruthy();
    expect(screen.queryByText(REMINDER)).toBeNull();
  });

  it("not with nothing in the account yet, and not with backup on or undecided", () => {
    show({ income: 0 });
    expect(screen.queryByText(WARNING)).toBeNull();
    show({ syncChoice: { enabled: true, decidedAt: OFF.decidedAt } });
    expect(screen.queryByText(WARNING)).toBeNull();
    show({ syncChoice: undefined });
    expect(screen.queryByText(WARNING)).toBeNull();
  });

  it("\"Download my data\" makes the file, and the warning is back 7 days later, not before", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Download my data" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(WARNING)).toBeNull();
    localStorage.setItem("essa_last_export_u1", daysAgo(6.9));
    show();
    expect(screen.queryByText(WARNING)).toBeNull();
    localStorage.setItem("essa_last_export_u1", daysAgo(7));
    show();
    expect(screen.getByText(WARNING)).toBeTruthy();
  });

  it("\"Not now\" puts it off 7 days", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText(WARNING)).toBeNull();
    show();
    expect(screen.queryByText(WARNING)).toBeNull();
    vi.setSystemTime(new Date("2026-11-27T09:00:00.000Z"));
    show();
    expect(screen.getByText(WARNING)).toBeTruthy();
  });

  it("\"Open Profile\" goes there, where backup is turned on, and downloads nothing", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Open Profile" }));
    expect(ROUTER.push).toHaveBeenCalledWith("/profile");
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});

describe("a browser the rule doesn't cover", () => {
  it("keeps the 14-day reminder, with no word of Safari", () => {
    browser(CHROME);
    show();
    expect(screen.queryByText(REMINDER)).toBeNull();
    localStorage.setItem("essa_export_clock_u1", daysAgo(14));
    show();
    expect(screen.getByText(REMINDER)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open Profile" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/7 days/);
  });
});
