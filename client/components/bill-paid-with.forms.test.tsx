// "Paid with" on a bill's own forms (docs/plans/bill-paid-with.md): New recurring payment, Edit recurring, "+extra" and
// the rows. The confirm itself is app/page.bill-paid-with.test.tsx.
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import InputPanel from "./InputPanel";
import EditRecurringSheet from "./EditRecurringSheet";
import RecurringScreen from "./screens/RecurringScreen";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredCard, type StoredRecurring } from "../lib/localData";

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 9, 10, 10, 0), toFake: ["Date"] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const VISA: StoredCard = { id: "c-visa", type: "Visa", last4: "4242", label: "Visa •••• 4242" };
/** With one card saved, Card picks it (only-card.test.tsx); with two, the person chooses. */
const TWO = [VISA, { id: "c-amex", type: "Amex", last4: "1111", label: "Amex •••• 1111" } as StoredCard];
const GYM: StoredRecurring = {
  id: "r-gym", name: "Gym", emoji: "🏋️", amount: 50, currency: "USD", frequency: "monthly", bucket: "WANTS",
  startDate: "2026-09-15", endDate: null, totalAmount: null, createdAt: "2026-10-01T00:00:00.000Z",
};
const BY_CARD: StoredRecurring = { ...GYM, paymentMethod: "card", cardId: "c-visa", cardLabel: VISA.label };

let current: LocalFinancials;
let writes = 0;
/** The surface on live data, as the page gives it. */
function live(recurring: StoredRecurring[], el: (d: LocalFinancials, onChange: (d: LocalFinancials) => void) => React.ReactElement, cards = [VISA]) {
  current = { ...DEFAULT_DATA, income: 3000, cards, recurring } as LocalFinancials;
  writes = 0;
  function Live() {
    const [d, set] = useState(current);
    return <ThemeProvider>{el(d, (n) => { writes++; current = n; set(n); })}</ThemeProvider>;
  }
  render(<Live />);
}
function finances(recurring: StoredRecurring[], cards?: StoredCard[]) {
  live(recurring, (d, onChange) => <InputPanel financials={d} dashData={computeDashboard(d)} onChange={onChange} onEdit={vi.fn()} onPay={vi.fn()} />, cards);
  fireEvent.click(screen.getByRole("button", { name: /Manage/ }));
  fireEvent.click(screen.getByRole("button", { name: /Recurring Payments/ }));
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
/** Cash, Card or Other: the button's name starts with its icon. */
const method = (name: "Cash" | "Card" | "Other") => press(new RegExp(`${name}$`));

describe("New recurring payment", () => {
  const fill = () => { type("new-rec-name", "Internet"); type("new-rec-amount", "40"); };

  it("saves the card chosen", () => {
    finances([], TWO);
    fill();
    method("Card");
    expect(screen.getByText("Choose a card, or add one.")).toBeTruthy();
    press("Visa •••• 4242");
    press("+ Add recurring");
    expect(current.recurring[0]).toMatchObject({ name: "Internet", paymentMethod: "card", cardId: "c-visa", cardLabel: "Visa •••• 4242" });
  });

  it("nothing chosen, or Card with no card: nothing is kept, so the first payment asks", () => {
    finances([], TWO);
    fill();
    press("+ Add recurring");
    expect(current.recurring[0]).not.toHaveProperty("paymentMethod");
    fill();
    method("Card");
    press("+ Add recurring");
    expect(current.recurring[1]).not.toHaveProperty("paymentMethod");
  });
});

describe("+extra", () => {
  const extra = (amount: string) => {
    press("Log an extra payment");
    fireEvent.change(screen.getByPlaceholderText("Extra amount"), { target: { value: amount } });
    press("Log");
  };

  it("comes off the bill's card", () => {
    finances([BY_CARD]);
    extra("20");
    expect(current.transactions[0]).toMatchObject({ amount: 20, paymentMethod: "card", cardId: "c-visa", extraForRecurringId: "r-gym" });
  });

  it("on a bill that doesn't say, asks, logs with the answer, and the bill keeps it", () => {
    finances([GYM]);
    extra("20");
    const dialog = screen.getByRole("dialog", { name: "How did you pay Gym?" });
    expect(dialog.textContent).toContain("$20.00 extra");
    expect(current.transactions).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Other" }));
    expect(current.transactions[0]).toMatchObject({ amount: 20, paymentMethod: "other", extraForRecurringId: "r-gym" });
    expect(current.recurring[0].paymentMethod).toBe("other");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Edit recurring", () => {
  const edit = (r: StoredRecurring, cards?: StoredCard[]) => live([r], (d, onChange) => <EditRecurringSheet recurring={d.recurring[0]} financials={d} onChange={onChange} onClose={vi.fn()} />, cards);

  it("sets the card on a bill that had none", () => {
    edit(GYM);
    method("Card");
    press("Visa •••• 4242");
    press("Save");
    expect(current.recurring[0]).toMatchObject({ paymentMethod: "card", cardId: "c-visa", cardLabel: "Visa •••• 4242" });
  });

  it("changing to Cash drops the card", () => {
    edit(BY_CARD);
    method("Cash");
    press("Save");
    expect(current.recurring[0].paymentMethod).toBe("cash");
    expect(current.recurring[0]).not.toHaveProperty("cardId");
    expect(current.recurring[0]).not.toHaveProperty("cardLabel");
  });

  it("Card with no card chosen, or the same card again, writes nothing", () => {
    edit(BY_CARD, TWO);
    method("Card");
    expect(screen.getByText("Choose a card, or add one.")).toBeTruthy();
    press("Visa •••• 4242");
    press("Save");
    expect(writes).toBe(0);
  });

  it("a card added there is saved and used", () => {
    edit(GYM);
    method("Card");
    press("+ New card");
    type("card-picker-new-last4", "1111");
    press("Save & use");
    press("Save");
    expect(current.cards.map((c) => c.last4)).toEqual(["4242", "1111"]);
    expect(current.recurring[0]).toMatchObject({ paymentMethod: "card", cardId: current.cards[1].id });
  });
});

describe("the rows say how a bill is paid", () => {
  it("My Finances and Recurring name the card; a bill that doesn't say shows nothing", () => {
    finances([BY_CARD, { ...GYM, id: "r-2", name: "Club" }]);
    const row = (name: string) => screen.getByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").includes(name) && el.classList.contains("text-sm")).nextElementSibling!.textContent;
    expect(row("Gym")).toContain("Visa •••• 4242");
    expect(row("Club")).not.toMatch(/Visa|Cash|Other/);
    cleanup();
    live([BY_CARD], (d) => <RecurringScreen financials={d} onEdit={vi.fn()} />);
    expect(document.body.textContent).toContain("$50.00 · Monthly · Visa •••• 4242");
  });
});
