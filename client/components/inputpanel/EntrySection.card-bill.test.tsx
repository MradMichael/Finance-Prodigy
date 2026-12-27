// Paying off a card (docs/plans/four-from-the-audit.md, 1), from Log an entry. Audit 2.2: a $300 purchase and then its
// $300 card bill logged as Needs showed $600 spent.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import InputPanel from "../InputPanel";
import { computeDashboard } from "../../lib/computeDashboard";
import { DEFAULT_DATA, derivedDebtBalance, type LocalFinancials, type StoredCard, type StoredDebt, type StoredTransaction } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 10, 13, 12, 0), toFake: ["Date"] }); }); // 13 November 2026
afterEach(() => { cleanup(); vi.useRealTimers(); });

let latest: LocalFinancials;
let writes = 0;
function Harness({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  latest = d;
  return <InputPanel financials={d} dashData={computeDashboard(d)} onChange={(n) => { writes++; setD(n); }} onEdit={vi.fn()} onPay={vi.fn()} />;
}
const VISA = { id: "d1", name: "Visa", balance: 300, openingBalance: 300, apr: 0, minPayment: 0, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" } as StoredDebt;
const NEO: StoredCard = { id: "c1", type: "Mastercard", last4: "9999", label: "Mastercard •••• 9999" };
const SHOES: StoredTransaction = { id: "t1", amount: 300, currency: "USD", bucket: "WANTS", description: "Shoes", date: "2026-11-05", paymentMethod: "card" };
const start = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, cards: [NEO], debts: [VISA], transactions: [SHOES], ...o }) as LocalFinancials;
const tile = (text: string) => screen.getAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent?.includes(text))!;
const amount = (v: string) => fireEvent.change(document.getElementById("tx-amount")!, { target: { value: v } });
const desc = (v: string) => fireEvent.change(document.getElementById("tx-desc")!, { target: { value: v } });
const addButton = () => screen.getByRole("button", { name: /\+ Add entry/ }) as HTMLButtonElement;
const which = () => screen.queryByLabelText("Which card did you pay off?") as HTMLSelectElement | null;
function open(initial = start()) { render(<Harness initial={initial} />); writes = 0; }

it("asks which card, and + Add entry waits for the answer", () => {
  open();
  expect(which()).toBeNull();
  fireEvent.click(tile("Paying off a card"));
  expect(tile("Transfer").getAttribute("aria-pressed")).toBe("false");
  expect(screen.queryByLabelText("Money borrowed for")).toBeNull();
  expect(Array.from(which()!.options).map((o) => o.textContent)).toEqual(["Choose the card.", "Visa", "Mastercard •••• 9999", "Another card"]);
  amount("300");
  expect(addButton().disabled).toBe(true);
});

it("the same $300 counts once, and the debt goes down", () => {
  open();
  amount("300");
  fireEvent.click(tile("Paying off a card"));
  fireEvent.change(which()!, { target: { value: "debt:d1" } });
  fireEvent.click(addButton());
  expect(writes).toBe(1);
  expect(latest.transactions).toHaveLength(2);
  expect(latest.transactions[0]).toMatchObject({ bucket: "TRANSFER", amount: -300, debtId: "d1", date: "2026-11-13" });
  expect(computeDashboard(latest).month.totalSpend).toBe(300);
  expect(derivedDebtBalance(VISA, latest.transactions, latest)).toBe(0);
  expect(screen.getByText(/Card bill logged, \$300\.00\. Not counted as spending\./)).toBeTruthy();
});

it("a Needs entry that reads like a card's bill asks, and one tap changes it", () => {
  open();
  desc("Groceries");
  expect(screen.queryByText(/Is this a card bill\?/)).toBeNull();
  desc("Visa bill");
  expect(screen.getByText(/Is this a card bill\?/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "It's a card bill" }));
  expect(tile("Paying off a card").getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByText(/Is this a card bill\?/)).toBeNull();
  expect((document.getElementById("tx-desc") as HTMLInputElement).value).toBe("Visa bill");
});

it("another type picked ends it: a Transfer is money arriving again", () => {
  open();
  fireEvent.click(tile("Paying off a card"));
  fireEvent.click(tile("Transfer"));
  expect(which()).toBeNull();
  amount("25");
  fireEvent.click(addButton());
  expect(latest.transactions[0]).toMatchObject({ bucket: "TRANSFER", amount: 25 });
});

it("no debt and no saved card: nothing to ask", () => {
  open(start({ debts: [], cards: [] }));
  amount("40");
  fireEvent.click(tile("Paying off a card"));
  expect(which()).toBeNull();
  fireEvent.click(addButton());
  expect(latest.transactions[0]).toMatchObject({ bucket: "TRANSFER", amount: -40, description: "Card bill" });
});
