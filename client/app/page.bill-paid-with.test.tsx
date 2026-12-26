// A paid bill comes off the balance it was paid from (docs/plans/bill-paid-with.md). Confirming a bill always logged the
// payment as cash, so a gym paid by card lowered Cash and left the card alone. Now a bill says how it's paid; one that
// doesn't is asked about once, at its first payment, when there's a card saved. Made-up figures.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import type { LocalFinancials, StoredCard, StoredRecurring, TrackedBalance } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.com", name: "U One" };
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: vi.fn() }));
const saved: LocalFinancials[] = [];
let seed: Partial<LocalFinancials> = {};
vi.mock("../lib/localData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/localData")>();
  return {
    ...actual,
    loadData: vi.fn(async () => ({
      ...actual.DEFAULT_DATA, income: 3000, syncChoice: { enabled: false, decidedAt: "2026-10-01T08:00:00.000Z" }, ...seed,
    })),
    saveData: vi.fn(async (d: LocalFinancials) => { saved.push(d); }),
  };
});
vi.mock("../lib/syncService", () => ({
  fetchAndMerge: vi.fn(async () => ({ ok: false, error: "none", notFound: true })),
  pullFromServer: vi.fn(async () => ({ ok: false, error: "none" })),
  pushToServer: vi.fn(async () => ({ ok: true })),
  mergeAndPush: vi.fn(async () => ({ ok: false })),
  buildMergeNoticeText: () => ({ text: "", showReviewLink: false }),
  hasAutoPulled: () => true, markAutoPulled: vi.fn(), serverCopyExists: vi.fn(async () => null), getLastSyncTime: () => null,
  checkEmailExists: vi.fn(async () => true), applyBackupChoice: vi.fn(),
}));

import Home from "./page";
import { trackedBalanceExpected } from "../lib/computeDashboard";

const VISA: StoredCard = { id: "c-visa", type: "Visa", last4: "4242", label: "Visa •••• 4242" };
const GYM: StoredRecurring = {
  id: "r-gym", name: "Gym", emoji: "🏋️", amount: 50, currency: "USD", frequency: "monthly", bucket: "WANTS",
  startDate: "2026-10-15", endDate: null, totalAmount: null, createdAt: "2026-10-01T00:00:00.000Z",
};
const CASH: TrackedBalance = { id: "b-cash", name: "Cash", paymentMethod: "cash", startingBalance: 100, startingDate: "2026-10-01", currency: "USD" };
const CARD: TrackedBalance = { id: "b-visa", name: "Visa", paymentMethod: "card", cardId: "c-visa", startingBalance: 300, startingDate: "2026-10-01", currency: "USD" };

beforeEach(() => {
  saved.length = 0;
  seed = { cards: [VISA], trackedBalances: [CASH, CARD], recurring: [GYM] };
  vi.useFakeTimers({ now: new Date(2026, 9, 15, 10, 0), toFake: ["Date"] });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const last = () => saved[saved.length - 1];
const paid = () => last()?.transactions.find((t) => t.recurringId === "r-gym");
const holds = (d: LocalFinancials) => [CASH, CARD].map((b) => trackedBalanceExpected(b, d));
const ask = { name: "How did you pay Gym?" };
const yes = async () => {
  await screen.findByRole("region", { name: "Payment reminder" }, { timeout: 10000 });
  fireEvent.click(screen.getByRole("button", { name: "Yes, it's paid" }));
};

describe("a bill that doesn't say how it's paid", () => {
  it("is asked about; the card picked is what it comes off, and the bill keeps it", async () => {
    render(<Home />);
    await yes();
    const dialog = await screen.findByRole("dialog", ask);
    expect(dialog.textContent).toContain("$50.00, due 15/10/2026");
    expect(paid()).toBeUndefined(); // nothing logged before the answer
    fireEvent.click(within(dialog).getByRole("button", { name: "Visa •••• 4242" }));
    await waitFor(() => expect(paid()).toBeTruthy());
    expect(paid()).toMatchObject({ paymentMethod: "card", cardId: "c-visa", cardLabel: "Visa •••• 4242", amount: 50, cycleDate: "2026-10-15" });
    expect(holds(last())).toEqual([100, 250]); // Cash untouched, the card down by the gym
    expect(last().recurring[0]).toMatchObject({ paymentMethod: "card", cardId: "c-visa", cardLabel: "Visa •••• 4242" });
    expect(last().recurring[0].updatedAt).toBeTruthy(); // the person's edit, so the other device takes it
    // Looked for in the card: a message that lands as the dialog closes is also said by the dialog's own line for a second.
    await waitFor(() => expect(within(screen.getByRole("region", { name: "Payment reminder" }))
      .getByText("Logged Gym, $50.00, paid with Visa •••• 4242.")).toBeTruthy());
    expect(screen.queryByRole("dialog", ask)).toBeNull();
  }, 20000);

  it("\"Not now\" and Escape log nothing and keep nothing", async () => {
    render(<Home />);
    await yes();
    fireEvent.click(within(await screen.findByRole("dialog", ask)).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("dialog", ask)).toBeNull());
    await waitFor(() => expect((screen.getByRole("button", { name: "Yes, it's paid" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Yes, it's paid" }));
    await screen.findByRole("dialog", ask);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", ask)).toBeNull());
    expect(saved.some((d) => d.transactions.length > 0 || d.recurring[0].paymentMethod)).toBe(false);
  }, 20000);

  it("Renewing soon's Confirm asks the same", async () => {
    render(<Home />);
    fireEvent.click(await screen.findByTitle("Confirm this Gym payment", undefined, { timeout: 10000 }));
    fireEvent.click(within(await screen.findByRole("dialog", ask)).getByRole("button", { name: "Cash" }));
    await waitFor(() => expect(paid()?.paymentMethod).toBe("cash"));
    expect(holds(last())).toEqual([50, 300]);
    expect(last().recurring[0].paymentMethod).toBe("cash");
  }, 20000);

  it("with no card saved there's nothing to choose: cash at once, as before", async () => {
    seed = { ...seed, cards: [], trackedBalances: [CASH] };
    render(<Home />);
    await yes();
    await waitFor(() => expect(paid()?.paymentMethod).toBe("cash"));
    expect(screen.queryByRole("dialog", ask)).toBeNull();
    await waitFor(() => expect(screen.getByText("Logged Gym, $50.00, paid in cash.")).toBeTruthy());
  }, 20000);
});

describe("a bill that says how it's paid", () => {
  it("is logged in one tap, off that balance", async () => {
    seed = { ...seed, recurring: [{ ...GYM, paymentMethod: "card", cardId: "c-visa", cardLabel: VISA.label }] };
    render(<Home />);
    await yes();
    await waitFor(() => expect(paid()).toMatchObject({ paymentMethod: "card", cardId: "c-visa" }));
    expect(holds(last())).toEqual([100, 250]);
    expect(screen.queryByRole("dialog", ask)).toBeNull();
  }, 20000);
});
