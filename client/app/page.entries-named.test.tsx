// TODO 152, PR B2 (owner, 2026-12-02: E0 to E3), on the real Home. An entry whose amount is missing is left out of a debt's
// balance and the safety net (PR B); each figure that reads them names it: "Not counted, amount missing: Gum (01/12/2026)."
// (E1), "Jar (28/11/2026, share unknown)" for a safety-net share that's missing too (E2). Setup's safety-net box, where a
// typed figure becomes a correction, adds E3's sentence. Nothing says debt-free, "No debts", or fully funded while one is
// left out (the owner's rule on Projections' step list, 2026-12-02).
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

const AT = "2026-11-20T09:00:00.000Z";
const LOAN = { id: "d1", name: "Birch loan", openingBalance: 900, balance: 900, apr: 10, minPayment: 60, currency: "USD", createdAt: AT };
const tx = (o: object) => ({ currency: "USD", bucket: "NEEDS", paymentMethod: "cash", createdAt: AT, updatedAt: AT, ...o });
const GUM = tx({ id: "x1", amount: null, description: "Gum", date: "2026-12-01", debtId: "d1" });
const JAR = tx({ id: "x3", amount: null, bucket: "SAVINGS", description: "Jar", date: "2026-11-28", efAmount: null });
const ON_DEBT = "Not counted, amount missing: Gum (01/12/2026).";
const ON_NET = "Not counted, amount missing: Jar (28/11/2026, share unknown).";
const ON_WORTH = "Not counted, amount missing: Gum (01/12/2026) and Jar (28/11/2026, share unknown).";
const FIX_JAR = "Fix the missing amount on Jar (28/11/2026, share unknown) first. A figure typed now will be off by that amount once it's fixed.";
const base = (o: object = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, syncChoice: { enabled: false, decidedAt: AT }, emergencyFundBalance: 500, emergencyFundOpeningBalance: 500, recurringModelNoticeSeen: true, debts: [LOAN], transactions: [GUM, JAR], ...o }) as unknown as LocalFinancials;
/** Birch loan paid off by a counted payment, with Gum's amount missing too; the safety net far over its target. */
const DONE = () => base({ debts: [{ ...LOAN, openingBalance: 100, balance: 100 }], transactions: [GUM, JAR, tx({ id: "x2", amount: 100, description: "Paid", date: "2026-11-30", debtId: "d1" })], emergencyFundBalance: 100_000, emergencyFundOpeningBalance: 100_000 });
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open(d: LocalFinancials) {
  given = d;
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 4000 });
  await pass(500);
}
const go = async (name: string) => { fireEvent.click(screen.getAllByRole("button", { name })[0]); await pass(350); };
const body = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const NEVER = /Debt-free\. |Debt-free already|No debts|fully funded, exhale|Fully funded already/;

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-04T10:00:00") }); localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("a payment to Birch loan and a safety-net entry, their amounts missing", () => {
  it("Overview: the debt panel names Gum, the safety net names Jar, net worth names both", async () => {
    await open(base());
    expect(body()).toContain(ON_DEBT);
    expect(body()).toContain(ON_NET);
    expect(body()).toContain(ON_WORTH);
  });
  it("Debts: Birch loan's row names Gum, and so does the line under the total", async () => {
    await open(base());
    await go("Debts");
    const row = screen.getByText("Birch loan").closest<HTMLElement>("div.rounded-2xl")!;
    expect(row.textContent).toContain(ON_DEBT);
    expect(body().split(ON_DEBT).length - 1).toBe(2);
  });
  it("My Finances' Debts: Birch loan's row names Gum", async () => {
    await open(base());
    await go("My Finances");
    fireEvent.click(screen.getAllByRole("button", { name: /Manage/ })[0]); await pass(80);
    fireEvent.click(screen.getAllByRole("button", { name: /💳\s*Debts/ }).at(-1)!); await pass(80);
    const row = screen.getByText("Birch loan").closest<HTMLElement>("div.rounded-xl")!;
    expect(row.textContent).toContain(ON_DEBT);
  });
  it("Projections: the safety net names Jar; the plan names both", async () => {
    await open(base());
    await go("Projections");
    const net = screen.getAllByText("Safety net").map((p) => p.closest<HTMLElement>("div.rounded-2xl")!).find((c) => /of \$/.test(c.textContent ?? ""))!;
    expect(net.textContent).toContain(ON_NET);
    expect(body()).toContain("Not counted, amount missing: Gum (01/12/2026) and Jar (28/11/2026, share unknown).");
  });
  it("Journey: net worth names both; the safety net's figure names Jar", async () => {
    await open(base());
    await go("Journey");
    expect(body()).toContain(ON_WORTH);
    const fig = screen.getByText("built into your safety net").parentElement!;
    expect(fig.textContent).toContain(ON_NET);
  });
  it("Setup: the safety-net box names Jar, with E3's sentence", async () => {
    await open(base());
    await go("Setup");
    // Under the two boxes, full width; the balance box is described by it.
    const lines = document.getElementById("ef-balance-left-out")!;
    expect(lines.textContent).toContain(ON_NET);
    expect(lines.textContent).toContain(FIX_JAR);
    expect(document.getElementById("ef-balance")!.getAttribute("aria-describedby")).toBe("ef-balance-left-out");
    expect(document.getElementById("ef-balance")!.closest("div.grid")!.contains(lines)).toBe(false);
  });
});

describe("nothing says done while one is left out", () => {
  it("Overview: no \"No debts\", no \"fully funded, exhale\"", async () => {
    await open(DONE());
    expect(body()).not.toMatch(NEVER);
    expect(body()).toContain(ON_DEBT);
  });
  it("Debts: no \"Debt-free.\"; the line names Gum", async () => {
    await open(DONE());
    await go("Debts");
    expect(body()).not.toMatch(NEVER);
    expect(body()).toContain(ON_DEBT);
  });
  it("Projections: no \"Debt-free already\" nor \"Fully funded already\"; the steps say the amounts are missing", async () => {
    await open(DONE());
    await go("Projections");
    expect(body()).not.toMatch(NEVER);
    const steps = [...document.querySelectorAll("span")].find((s) => /^2\. Debt: /.test(s.textContent ?? ""))?.parentElement?.textContent ?? "";
    expect(steps).toContain("1. Safety net: amount missing");
    expect(steps).toContain("2. Debt: amount missing");
  });
  it("with nothing missing, as before: \"No debts\", \"fully funded, exhale\", \"already there\"", async () => {
    await open(base({ ...DONE(), transactions: [tx({ id: "x2", amount: 100, description: "Paid", date: "2026-11-30", debtId: "d1" })] }));
    expect(body()).toMatch(/No debts/);
    expect(body()).toMatch(/fully funded, exhale/);
    expect(body()).not.toContain("Not counted");
    await go("Projections");
    expect(body()).toMatch(/Fully funded already/);
    expect(body()).toMatch(/Debt-free already/);
  });
});
