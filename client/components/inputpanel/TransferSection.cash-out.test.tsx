// Took cash out (owner, 24 Dec 2026: "Continue the improvement"; the net worth thread's "took cash from NEO" idea; plan
// docs/plans/cash-from-card.md). One tap above the Transfer form sets it to "from this card, to Cash": the amount is
// all that's left to type, and the two legs are the ordinary transfer's, so nothing counts as spending.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import TransferSection, { useTransferForm } from "./TransferSection";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredCard, type StoredTransaction } from "../../lib/localData";

afterEach(() => cleanup());
const card: StoredCard = { id: "c1", type: "Visa", last4: "1234", label: "Visa •••• 1234" };
const fin = { ...DEFAULT_DATA, cards: [card] } as LocalFinancials;

function Harness({ update, cards = [card] }: { update: (p: Partial<LocalFinancials>) => void; cards?: StoredCard[] }) {
  const form = useTransferForm();
  return <TransferSection financials={fin} update={update} lbpRate={89_500} cards={cards} saveCard={() => null} showToast={() => {}} form={form} />;
}
const show = (update = vi.fn(), cards?: StoredCard[]) => { render(<ThemeProvider><Harness update={update} cards={cards} /></ThemeProvider>); return update; };

describe("took cash out of a card", () => {
  it("one tap sets the transfer to from the card, to Cash; the amount is all that's left", () => {
    const update = show();
    fireEvent.click(screen.getByRole("button", { name: "Cash out from Visa •••• 1234" }));
    fireEvent.change(document.getElementById("new-transfer-amount")!, { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: /Transfer/ }));
    const rows = (update.mock.calls[0][0] as { transactions: StoredTransaction[] }).transactions.slice(0, 2);
    expect(rows.map((t) => [t.bucket, t.paymentMethod, t.cardId ?? null, t.amount]).sort()).toEqual([
      ["TRANSFER", "card", "c1", -50],
      ["TRANSFER", "cash", null, 50],
    ].sort());
  });

  it("no saved card, no shortcut", () => {
    show(vi.fn(), []);
    expect(screen.queryByRole("button", { name: /^Cash out from/ })).toBeNull();
  });
});
