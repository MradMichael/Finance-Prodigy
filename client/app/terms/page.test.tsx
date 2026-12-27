// The Terms name the law they're under and have nothing left to fill in (docs/plans/privacy-and-terms.md).
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }));

import TermsPage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { TERMS_UPDATED } from "../../lib/legalDates";

afterEach(cleanup);

const text = () => {
  render(<ThemeProvider><TermsPage /></ThemeProvider>);
  return (document.body.textContent ?? "").replace(/\s+/g, " ");
};

it("are governed by the laws of Lebanon (the owner's choice, 27 December 2026)", () => {
  render(<ThemeProvider><TermsPage /></ThemeProvider>);
  const section = screen.getByRole("heading", { name: "Governing law" }).closest("section")!;
  expect(section.textContent).toBe("Governing lawThese terms are governed by the laws of Lebanon.");
});

it("have no placeholder and no draft notice", () => {
  expect(text()).not.toMatch(/placeholder|draft|reviewed by a lawyer/i);
});

it("say the data is on the phone in the Android app", () => {
  expect(text()).toContain("Your financial data is stored encrypted in your own browser, or on your phone in the Android app;");
});

it("are dated the day the wording last went live", () => {
  expect(text()).toContain(`Last updated: ${TERMS_UPDATED}`);
});
