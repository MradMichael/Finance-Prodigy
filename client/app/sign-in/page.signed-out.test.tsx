// docs/plans/other-devices-sign-out.md: the sign-in page says why a device was signed out, with the address filled in.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("../../lib/auth", () => ({
  getSession: () => null, signIn: vi.fn(), signOut: vi.fn(), updateDevicePassword: vi.fn(), restartDeviceFromServer: vi.fn(),
}));

import SignInPage from "./page";
import { SIGNED_OUT_ELSEWHERE } from "../../lib/signedOutElsewhere";
import { ThemeProvider } from "../../contexts/ThemeContext";

const show = () => render(<ThemeProvider><SignInPage /></ThemeProvider>);
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(cleanup);

it("says so once, with the address", async () => {
  sessionStorage.setItem("essa_signed_out_elsewhere", "maya@example.test");
  show();
  expect(await screen.findByText(SIGNED_OUT_ELSEWHERE)).toBeTruthy();
  expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("maya@example.test");
  cleanup();
  show();
  expect(screen.queryByText(SIGNED_OUT_ELSEWHERE)).toBeNull();
});

it("says nothing after an ordinary sign-out", () => {
  show();
  expect(screen.queryByText(SIGNED_OUT_ELSEWHERE)).toBeNull();
  expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("");
});
