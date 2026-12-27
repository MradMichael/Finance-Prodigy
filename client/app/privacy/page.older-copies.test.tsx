// The privacy page names the copies of the database that deleting an account doesn't reach, besides the archive
// (docs/plans/privacy-and-terms.md), and the delete-account page points to them.
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }));

import PrivacyPage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DELETE_PAGE } from "../../lib/deleteAccountText";

afterEach(cleanup);

/** One section's text, by its heading. */
function section(name: string): string {
  render(<ThemeProvider><PrivacyPage /></ThemeProvider>);
  return (screen.getByRole("heading", { name }).closest("section")!.textContent ?? "").replace(/\s+/g, " ").trim();
}

it("names the eight copies, what they hold, who isn't in them, and that they have no end date yet", () => {
  expect(section("Deleting your data")).toContain(
    "Eight more copies of our database aren't reached either. We made them between 12 and 26 December 2026, before updating ESSA, " +
    "so we could go back if an update went wrong. Each holds the backups that were on our server when it was made, and a backup that " +
    "wasn't yet encrypted on your device can still be read there. An account made after 26 December 2026 isn't in any of them. " +
    "We haven't set the day we'll delete them; when we do, this page will say it.",
  );
});

it("the delete-account page sends people here for them, and no longer offers to remove them by email", () => {
  expect(DELETE_PAGE.stays).toContain(
    "Older copies of our database, made up to 26 December 2026, aren't reached either; the Privacy Policy says what they are and how long we keep them.",
  );
  expect(DELETE_PAGE.stays).not.toContain("an email to us removes them");
});

it("no draft notice is left", () => {
  render(<ThemeProvider><PrivacyPage /></ThemeProvider>);
  expect(document.body.textContent).not.toMatch(/draft|reviewed by a lawyer/i);
});
