// Money you lent (owner, 21 Dec 2026: "Build everything till the end"; plan docs/plans/money-lent.md).
// The figures and the sync are tested in lib/lent.test.ts and lib/lent-sync.test.ts. Here: the screen.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import LentScreen from "./LentScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials } from "../../lib/localData";
import type { StoredLent } from "../../lib/lent";
import { NAV } from "./shared";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-21T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const loan = (o: Partial<StoredLent> = {}): StoredLent => ({
  id: "l1", person: "Rami", amount: 200, currency: "USD", date: "2026-12-01", repayments: [], createdAt: "2026-12-01T09:00:00.000Z", ...o,
});
const show = (moneyLent: StoredLent[] = []) => {
  const onChange = vi.fn();
  const d = { ...DEFAULT_DATA, lbpRate: 89500, moneyLent } as LocalFinancials;
  render(<ThemeProvider><LentScreen financials={d} onChange={onChange} /></ThemeProvider>);
  return onChange;
};
const last = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.at(-1)![0] as LocalFinancials;
const src = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");

describe("Money you lent", () => {
  it("is in the menu as \"Money you lent\", after Debts", () => {
    const keys = NAV.map((x) => x.key);
    expect(NAV.find((x) => x.key === "lent")?.label).toBe("Money you lent");
    expect(keys.indexOf("lent")).toBe(keys.indexOf("debts") + 1);
  });

  it("loads on first use and is preloaded with the others; the page shows it", () => {
    const lazy = src("app/screens.lazy.tsx");
    expect(lazy).toMatch(/export const LentScreen = lazyScreen\(\(\) => import\("\.\.\/components\/screens\/LentScreen"\)\);/);
    expect(lazy).toMatch(/const ALL = \[[^\]]*\bLentScreen\b[^\]]*\]/);
    expect(src("app/screens.sync.tsx")).toMatch(/export \{ default as LentScreen \} from "\.\.\/components\/screens\/LentScreen";/);
    expect(src("app/page.tsx")).toMatch(/\{screen === "lent" +&& <LentScreen financials=\{financials\} onChange=\{handleChange\} \/>\}/);
  });

  it("adds a loan: who, how much, the day and a note", () => {
    const onChange = show();
    expect(screen.getByText("Nobody owes you money here yet.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Who"), { target: { value: "Maya" } });
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "150" } });
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Concert tickets" } });
    fireEvent.click(screen.getByRole("button", { name: "+ Add" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(last(onChange).moneyLent).toEqual([expect.objectContaining({ person: "Maya", amount: 150, currency: "USD", date: "2026-12-21", note: "Concert tickets", repayments: [] })]);
  });

  it("shows what's owed to you, each loan with what's still owed and since when", () => {
    show([loan(), loan({ id: "l2", person: "Maya", amount: 8950000, currency: "LBP", date: "2026-12-20" })]);
    expect(screen.getByText("Owed to you").parentElement!.textContent).toContain("$300");
    expect(screen.getByText("By 2 people, lira at today's rate.")).toBeTruthy();
    const rami = within(screen.getByRole("list", { name: "Owed to you" })).getByRole("listitem", { name: "Rami" });
    expect(rami.textContent).toContain("Lent on 01/12/2026, 20 days ago");
    expect(rami.textContent).toContain("owed of");
  });

  it("records a repayment", () => {
    const onChange = show([loan()]);
    fireEvent.click(screen.getByRole("button", { name: "Paid back" }));
    fireEvent.change(screen.getByLabelText("Amount paid back (USD)"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: "Save repayment" }));
    expect(last(onChange).moneyLent![0].repayments).toEqual([expect.objectContaining({ amount: 50, date: "2026-12-21" })]);
  });

  it("refuses a repayment of more than what's owed, and says why", () => {
    const onChange = show([loan()]);
    fireEvent.click(screen.getByRole("button", { name: "Paid back" }));
    fireEvent.change(screen.getByLabelText("Amount paid back (USD)"), { target: { value: "250" } });
    fireEvent.click(screen.getByRole("button", { name: "Save repayment" }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("That's more than what's still owed.");
  });

  it("a paid back loan sits under \"Paid back or closed\", and isn't counted", () => {
    show([loan({ repayments: [{ id: "p", amount: 200, date: "2026-12-10" }] })]);
    expect(screen.queryByText("Owed to you")).toBeNull();
    const row = within(screen.getByRole("list", { name: "Paid back or closed" })).getByRole("listitem", { name: /Rami/ });
    expect(row.textContent).toContain("Paid back $200.00 so far");
  });

  it("close it, after a confirm, and reopen", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const onChange = show([loan()]);
    fireEvent.click(screen.getByRole("button", { name: "Close it" }));
    expect(last(onChange).moneyLent![0].closedAt).toBeTruthy();
    cleanup();
    const again = show([loan({ closedAt: "2026-12-20T00:00:00.000Z" })]);
    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    expect(last(again).moneyLent![0].closedAt).toBeUndefined();
  });

  it("delete, after a confirm, records the deletion", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const onChange = show([loan()]);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(last(onChange).moneyLent).toEqual([]);
    expect(last(onChange).deletedKeys?.moneyLent?.map((t) => t.key)).toEqual(["l1"]);
  });

  // A reminder for money you lent (owner, 24 Dec 2026; docs/plans/lent-reminder.md): words to edit, copy or open in
  // WhatsApp. ESSA sends nothing and stores nothing.
  it("Remind shows a message to edit, with Copy and Open WhatsApp, and changes nothing", () => {
    const onChange = show([loan()]);
    fireEvent.click(screen.getByRole("button", { name: "Remind" }));
    const box = screen.getByRole("textbox", { name: "Reminder to Rami" }) as HTMLTextAreaElement;
    expect(box.value).toBe("Hi Rami, just a friendly reminder about the $200 I lent you on 01/12/2026. Whenever suits you is fine.");
    fireEvent.change(box, { target: { value: "Hey Rami!" } });
    expect((screen.getByRole("link", { name: "Open WhatsApp" }) as HTMLAnchorElement).href).toBe("https://wa.me/?text=Hey%20Rami!");
    expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("no Remind on a loan paid back", () => {
    show([loan({ repayments: [{ id: "p1", amount: 200, date: "2026-12-10" }] })]);
    expect(screen.queryByRole("button", { name: "Remind" })).toBeNull();
  });
});
