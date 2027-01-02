// Profile opens only after signing in, so the language can be picked on the pages before it too (docs/plans/arabic.md, part 8).
import { it, expect, vi, afterEach } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";

const ROUTER = { replace: vi.fn(), push: vi.fn(), back: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../lib/emailCode", async (real) => ({ ...(await real<object>()), emailCodesOn: async () => false }));

import { ThemeProvider } from "../contexts/ThemeContext";
import RecoverPage from "./recover/page";
import SignInPage from "./sign-in/page";
import SignUpPage from "./sign-up/page";

afterEach(() => { cleanup(); localStorage.clear(); });

it.each([["signing in", SignInPage], ["creating an account", SignUpPage], ["recovering one", RecoverPage]])("%s shows the three names, under the form", async (_, Page) => {
  await act(async () => { render(<ThemeProvider><Page /></ThemeProvider>); });
  const group = screen.getByRole("group", { name: "Language" });
  expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["English", "Français", "العربية"]);
  expect(document.querySelector("form")!.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
