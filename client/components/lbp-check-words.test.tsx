// TODO 138 / AUDIT 2.4.188 (owner, session 69's follow-ups, P4: L1 and L2, the same verb in both): the lira check called a
// debt, an income or a payback "a real purchase". A debt's balance gets L1; money coming in (an Income, or a Transfer that
// gained) gets L2, on the entry form, its split and Edit entry. Spending keeps its words, a goal payment its own. The
// heading and the buttons are the same everywhere.
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import InputPanel from "./InputPanel";
import EditTransactionSheet from "./EditTransactionSheet";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../lib/localData";

afterEach(cleanup);

const L1 = "300 LBP is unusually low for a debt. Did you mean to enter this in USD instead?";
const L2 = "300 LBP is unusually low for money coming in. Did you mean to enter this in USD instead?";
const PURCHASE = "300 LBP is unusually low for a real purchase — most things this cheap are actually meant to be USD. Did you mean to log this in USD instead?";

let latest: LocalFinancials;
function Harness({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  latest = d;
  return <InputPanel financials={d} dashData={computeDashboard(d)} onChange={setD} onEdit={vi.fn()} onPay={vi.fn()} />;
}
const start = () => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, cards: [], debts: [], transactions: [] }) as LocalFinancials;
const type = (id: string, v: string) => fireEvent.change(document.getElementById(id)!, { target: { value: v } });
const tile = (t: string) => screen.getAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent?.includes(t))!;
const add = () => fireEvent.click(screen.getByRole("button", { name: /\+ Add entry/ }));
const lira = () => fireEvent.click(screen.getAllByRole("button", { name: "L£ LBP" }).at(-1)!);
const dialog = () => screen.getByRole("dialog", { name: "Confirm low LBP amount" });
const words = () => dialog().querySelectorAll("p")[1].textContent;
const frame = () => ({ heading: dialog().querySelector("p")!.textContent, buttons: [...dialog().querySelectorAll("button")].map((b) => b.textContent) });
const FRAME = { heading: "Double-check this amount", buttons: ["Let me fix the currency", "No, save it as 300 LBP"] };

describe("the debt form", () => {
  it("L1, and saving goes ahead", () => {
    render(<Harness initial={start()} />);
    fireEvent.click(screen.getByRole("button", { name: /Manage/ }));
    fireEvent.click(screen.getByRole("button", { name: /Debts/ }));
    type("new-debt-name", "Family loan");
    type("new-debt-balance", "300");
    lira();
    type("new-debt-received", "cash");
    fireEvent.click(screen.getByRole("button", { name: "+ Add debt" }));
    expect(words()).toBe(L1);
    expect(frame()).toEqual(FRAME);
    fireEvent.click(screen.getByRole("button", { name: "No, save it as 300 LBP" }));
    expect(latest.debts).toHaveLength(1);
    expect(latest.transactions).toHaveLength(1);
  });
});

describe("the entry form", () => {
  const log = (t: string) => { render(<Harness initial={start()} />); fireEvent.click(tile(t)); lira(); type("tx-amount", "300"); type("tx-desc", "x"); add(); };
  it.each([["Income", L2], ["Transfer", L2], ["Needs", PURCHASE], ["Wants", PURCHASE], ["Savings", PURCHASE]])("%s", (t, expected) => {
    log(t);
    expect(words()).toBe(expected);
    expect(frame()).toEqual(FRAME);
  });
  it.each([["Income", L2], ["Transfer", L2], ["Needs", PURCHASE]])("split across USD and LBP, %s", (t, expected) => {
    render(<Harness initial={start()} />);
    fireEvent.click(tile(t));
    fireEvent.click(screen.getByRole("button", { name: "Split across USD and LBP?" }));
    type("tx-split-usd", "10");
    type("tx-split-lbp", "300");
    add();
    expect(words()).toBe(expected);
  });
  it("a Transfer for a new debt is money coming in too", () => {
    render(<Harness initial={start()} />);
    fireEvent.click(tile("Transfer"));
    lira();
    type("tx-amount", "300");
    type("tx-borrowed-for", "new");
    add();
    expect(words()).toBe(L2);
  });
});

describe("Edit entry", () => {
  const row = (o: Partial<StoredTransaction>): StoredTransaction => ({ id: "t1", amount: 300, currency: "LBP", bucket: "NEEDS", description: "x", date: "2026-11-20", paymentMethod: "cash", ...o }) as StoredTransaction;
  const open = (t: StoredTransaction) => {
    render(<ThemeProvider><EditTransactionSheet transaction={t} financials={{ ...start(), transactions: [t] }} onChange={vi.fn()} onClose={vi.fn()} /></ThemeProvider>);
  };
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
  it.each<[string, Partial<StoredTransaction>, string]>([
    ["Income", { bucket: "INCOME" }, L2],
    ["a Transfer that gained", { bucket: "TRANSFER" }, L2],
    ["a foreign-cash change-back", { bucket: "TRANSFER", fx: { kind: "back", amount: 28, code: "EUR" } } as Partial<StoredTransaction>, L2],
    ["a Transfer that lost", { bucket: "TRANSFER", amount: -300 }, PURCHASE],
    ["Needs", {}, PURCHASE],
    ["Savings", { bucket: "SAVINGS" }, PURCHASE],
  ])("%s", (_name, o, expected) => {
    open(row(o));
    save();
    expect(words()).toBe(expected);
    expect(frame()).toEqual(FRAME);
  });
  it("the words follow the type on screen, not the stored one", () => {
    open(row({}));
    fireEvent.click(screen.getByRole("button", { name: /^\S+ Income$/ }));
    save();
    expect(words()).toBe(L2);
  });
  it("and the direction on screen", () => {
    open(row({ bucket: "TRANSFER" }));
    fireEvent.click(screen.getByRole("button", { name: /Pool lost this/ }));
    save();
    expect(words()).toBe(PURCHASE);
  });
});
