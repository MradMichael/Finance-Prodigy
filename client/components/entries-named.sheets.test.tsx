// TODO 152, PR B2 (owner, 2026-12-02: E0 to E3). The sheets, the entry form and the close dialog: each figure that reads a
// debt's balance or the safety net names the entries left out of it; where a typed figure becomes a correction (Edit debt's
// balance, closing a cycle's fund and debts), E3's sentence too, one sentence naming them all.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { ThemeProvider } from "../contexts/ThemeContext";
import InputPanel from "./InputPanel";
import EditDebtSheet from "./EditDebtSheet";
import PayDebtSheet from "./PayDebtSheet";
import BalanceCheckScreen from "./screens/BalanceCheckScreen";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredDebt } from "../lib/localData";
/** 2.4.143 Fix A: the close button names the cycle that just ended ("Close 27 Oct – 26 Nov"). */
const CLOSE_BUTTON = /^Close (?!cycle$|the cycle )/;

afterEach(cleanup);
const AT = "2026-11-20T09:00:00.000Z";
const LOAN = { id: "d1", name: "Birch loan", openingBalance: 900, balance: 900, apr: 10, minPayment: 60, currency: "USD", createdAt: AT } as StoredDebt;
const tx = (o: object) => ({ currency: "USD", bucket: "NEEDS", paymentMethod: "cash", createdAt: AT, updatedAt: AT, ...o });
const GUM = tx({ id: "x1", amount: null, description: "Gum", date: "2026-12-01", debtId: "d1" });
const RENT = tx({ id: "x2", amount: null, description: "Rent", date: "2026-12-03", debtId: "d1" });
const JAR = tx({ id: "x3", amount: null, bucket: "SAVINGS", description: "Jar", date: "2026-11-28", efAmount: null });
const CASH = { id: "tb-cash", name: "Cash", paymentMethod: "cash", currency: "USD", startingBalance: 100, startingDate: "2026-11-01" };
const base = (o: object = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, emergencyFundBalance: 500, emergencyFundOpeningBalance: 500, recurringModelNoticeSeen: true, debts: [LOAN], transactions: [GUM, JAR], ...o }) as unknown as LocalFinancials;
const ON_DEBT = "Not counted, amount missing: Gum (01/12/2026).";
const ON_NET = "Not counted, amount missing: Jar (28/11/2026, share unknown).";
const FIX_GUM = "Fix the missing amount on Gum (01/12/2026) first. A figure typed now will be off by that amount once it's fixed.";
const FIX_BOTH = "Fix the missing amounts on Gum (01/12/2026) and Rent (03/12/2026) first. A figure typed now will be off by those amounts once they're fixed.";
const FIX_JAR = "Fix the missing amount on Jar (28/11/2026, share unknown) first. A figure typed now will be off by that amount once it's fixed.";
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

describe("Edit debt: the balance box", () => {
  it("one payment left out: the line and the singular sentence", () => {
    render(<ThemeProvider><EditDebtSheet debt={LOAN} financials={base()} onChange={vi.fn()} onClose={vi.fn()} /></ThemeProvider>);
    expect(text()).toContain(ON_DEBT);
    expect(text()).toContain(FIX_GUM);
    // A screen reader hears both on the balance box.
    const box = document.getElementById("edit-debt-balance")!;
    expect(box.getAttribute("aria-describedby")).toBe("edit-debt-left-out");
    expect(document.getElementById("edit-debt-left-out")!.textContent).toContain(FIX_GUM);
  });
  it("two: one sentence naming both", () => {
    render(<ThemeProvider><EditDebtSheet debt={LOAN} financials={base({ transactions: [GUM, RENT] })} onChange={vi.fn()} onClose={vi.fn()} /></ThemeProvider>);
    expect(text()).toContain("Not counted, amount missing: Gum (01/12/2026) and Rent (03/12/2026).");
    expect(text()).toContain(FIX_BOTH);
  });
  it("a debt whose balance is missing: its payments are named there too (what's typed is added to what was paid)", () => {
    const d = { ...LOAN, openingBalance: null, balance: null } as unknown as StoredDebt;
    render(<ThemeProvider><EditDebtSheet debt={d} financials={base({ debts: [d] })} onChange={vi.fn()} onClose={vi.fn()} /></ThemeProvider>);
    expect(text()).toContain(FIX_GUM);
  });
  it("nothing left out: neither", () => {
    render(<ThemeProvider><EditDebtSheet debt={LOAN} financials={base({ transactions: [] })} onChange={vi.fn()} onClose={vi.fn()} /></ThemeProvider>);
    expect(text()).not.toMatch(/Not counted|Fix the missing/);
  });
});

describe("Pay debt", () => {
  it("under what's owed, Gum; under \"Pay this from Safety net\", Jar; no correction sentence (a payment isn't one)", () => {
    render(<ThemeProvider><PayDebtSheet debt={LOAN} financials={base()} onChange={vi.fn()} onClose={vi.fn()} /></ThemeProvider>);
    expect(text()).toContain(ON_DEBT);
    expect(text()).toContain(ON_NET);
    expect(text()).not.toContain("Fix the missing");
  });
});

describe("the entry form's safety-net lines", () => {
  const panel = () => { const d = base(); render(<ThemeProvider><InputPanel financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} onEdit={vi.fn()} onPay={vi.fn()} /></ThemeProvider>); };
  const toggle = (label: string) => fireEvent.click(screen.getAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent?.includes(label))!);
  it("Savings, \"Also add to Safety net\": its figure names Jar", () => {
    panel(); toggle("Savings");
    const add = screen.getByRole("button", { name: /Also add to Safety net/ });
    expect(add.parentElement!.textContent).toContain(ON_NET);
  });
  it("Needs, \"Pay this from Safety net\": its figure names Jar", () => {
    panel(); toggle("Needs");
    const from = screen.getByRole("button", { name: /Pay this from Safety net/ });
    expect(from.parentElement!.textContent).toContain(ON_NET);
  });
  const full = (o: object) => { const d = base({ emergencyFundBalance: 100_000, emergencyFundOpeningBalance: 100_000, ...o }); render(<ThemeProvider><InputPanel financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} onEdit={vi.fn()} onPay={vi.fn()} /></ThemeProvider>); toggle("Savings"); };
  it("Savings, the fund over its target with Jar left out: not \"fully funded\"; the toggle stays, with the line", () => {
    full({});
    expect(text()).not.toContain("Safety net is fully funded");
    expect(screen.getByRole("button", { name: /Also add to Safety net/ }).parentElement!.textContent).toContain(ON_NET);
  });
  it("the same with nothing left out: \"Safety net is fully funded\", as before", () => {
    full({ transactions: [] });
    expect(text()).toContain("Safety net is fully funded");
  });
});

describe("closing a cycle: the fund's row and the debt's row", () => {
  it("each names what it leaves out, with E3's sentence", () => {
    const d = base({ trackedBalances: [CASH] });
    render(<ThemeProvider><BalanceCheckScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} /></ThemeProvider>);
    fireEvent.click(screen.getAllByRole("button", { name: CLOSE_BUTTON })[0]);
    const fund = document.getElementById("close-adj-ef")!.closest<HTMLElement>("div.rounded-xl")!;
    expect(fund.textContent).toContain(ON_NET);
    expect(fund.textContent).toContain(FIX_JAR);
    const debt = document.getElementById("close-adj-d1")!.closest<HTMLElement>("div.rounded-xl")!;
    expect(within(debt).getByText(ON_DEBT)).toBeTruthy();
    expect(debt.textContent).toContain(FIX_GUM);
  });
  it("nothing left out: neither", () => {
    const d = base({ trackedBalances: [CASH], transactions: [] });
    render(<ThemeProvider><BalanceCheckScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} /></ThemeProvider>);
    fireEvent.click(screen.getAllByRole("button", { name: CLOSE_BUTTON })[0]);
    expect(document.getElementById("close-adj-ef")!.closest("div.rounded-xl")!.textContent).not.toMatch(/Not counted|Fix the missing/);
  });
});
