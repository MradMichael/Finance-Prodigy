// What ESSA asks our server about its French and Arabic wording is on the privacy page (docs/plans/arabic.md, part 3b), and it's
// what lib/publishedWords.test.ts shows the request to be.
import { it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }));

import PrivacyPage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";

afterEach(cleanup);

it("says what's asked, and that nothing about the person is", () => {
  render(<ThemeProvider><PrivacyPage /></ThemeProvider>);
  const text = (document.body.textContent ?? "").replace(/\s+/g, " ");
  expect(text).toContain("When you use ESSA in French or Arabic, it asks our own server now and then for corrections to its wording. The request says which language, and nothing about you or your data. In English nothing is asked.");
});
