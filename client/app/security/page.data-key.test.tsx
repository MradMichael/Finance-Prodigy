// docs/plans/older-data-keys.md, part 4: the pages said that the data key is never made from the password. For an account
// from before 4 July 2026 it was, on the device it was made on, until it's replaced.
import { it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }));

import SecurityPage from "./page";
import PrivacyPage from "../privacy/page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { STRONGER_KEY } from "../../lib/strongerKeyMessages";

afterEach(cleanup);
const text = (page: React.ReactNode) => {
  render(<ThemeProvider>{page}</ThemeProvider>);
  return (document.body.textContent ?? "").replace(/\s+/g, " ");
};

it.each([["Security", <SecurityPage key="s" />], ["Privacy", <PrivacyPage key="p" />]])("the %s page says which accounts' key was made from the password, and how it's replaced", (_name, page) => {
  const t = text(page);
  expect(t).not.toMatch(/never derived/);
  expect(t).toContain("made before 4 July 2026");
  expect(t).toContain(`${STRONGER_KEY.button} in Profile`);
  expect(t).toContain("reset your password there with your recovery code");
});
