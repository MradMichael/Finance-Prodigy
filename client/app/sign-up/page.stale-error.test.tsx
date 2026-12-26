// Sign-up's message goes once something is typed (docs/plans/audit-small-problems.md, 6). With a half-typed email the browser
// stops the form with its own message, so "All fields are required." from the press before stayed on beside it.
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../../lib/auth", () => ({
  getSession: () => null,
  signUp: vi.fn(async () => ({ ok: false, error: "All fields are required." })),
  signIn: vi.fn(),
}));
vi.mock("../../lib/syncService", () => ({ checkEmailExists: vi.fn(async () => false), markAutoPulled: vi.fn() }));

import SignUpPage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";

afterEach(cleanup);

it.each(["Your name", "you@email.com", "Min. 10 characters", "••••••••"])("typing in the \"%s\" box clears the last message", async (box) => {
  render(<ThemeProvider><SignUpPage /></ThemeProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(await screen.findByText("All fields are required.", undefined, { timeout: 3000 })).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText(box), { target: { value: "a" } });
  expect(screen.queryByText("All fields are required.")).toBeNull();
});
