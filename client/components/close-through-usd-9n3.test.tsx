// Phase 9-N, phase 3: the period close counts each account through USD at the closing period's rate for its
// currency (toUSDAtClose), and an account whose currency had no rate then can't be closed on a guess.
// Perturbations (each turns a test here red): the dialog ignores toUSDAtClose and uses toUSD (a euro amount read as
// dollars); an unpriced row doesn't block the close.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import CloseCycleModal from "./CloseCycleModal";
import { ThemeProvider } from "../contexts/ThemeContext";
import type { Currency, TrackedBalance } from "../lib/localData";

afterEach(() => cleanup());

const EUR_BOX = { id: "eur", name: "Euro box", paymentMethod: "cash", currency: "EUR" as Currency, startingBalance: 92, startingDate: "2026-11-01" } as TrackedBalance;

function open(toUSDAtClose: (a: number, c: string | undefined) => number | null) {
  const onConfirm = vi.fn();
  render(<ThemeProvider><CloseCycleModal cycleLabel="November 2026" rows={[{ tb: EUR_BOX, expectedAtClose: 100 }]} adjustmentRows={[]}
    daysLate={0} rangeEnd="30/11/2026" lbpRateAtClose={89_500} toUSDAtClose={toUSDAtClose} reopenable onConfirm={onConfirm} onCancel={vi.fn()} /></ThemeProvider>);
  fireEvent.change(document.getElementById("close-amt-eur")!, { target: { value: "92" } });
  const button = screen.getByRole("button", { name: "Close cycle" });
  return { onConfirm, button };
}

describe("9-N phase 3: the close counts a euro account through USD", () => {
  it("€92 at 0.92 is $100: it matches the $100 expected, and the record stores $100", () => {
    const { onConfirm, button } = open((a, c) => (c === "EUR" ? a / 0.92 : a));
    expect(screen.getByText("What Euro box actually holds (€)")).toBeTruthy();
    expect(screen.getByText("Matches what you logged.")).toBeTruthy();
    fireEvent.click(button);
    expect(onConfirm.mock.calls[0][0][0]).toMatchObject({ actual: 92, actualUSD: 100, expectedAtClose: 100 });
  });
  it("with no euro rate at the period's end it says so, shows no gap, and can't be closed", () => {
    const { onConfirm, button } = open((a, c) => (c === "EUR" ? null : a));
    expect(screen.getByText(/No EUR rate for the end of this period/)).toBeTruthy();
    expect(screen.queryByText(/Gap:|Matches what you logged/)).toBeNull();
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
