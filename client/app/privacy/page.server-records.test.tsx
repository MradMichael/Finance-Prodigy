// The privacy page says what the server writes down when it refuses someone or fails, and how long it is kept
// (docs/plans/privacy-and-terms.md). What is written: server/src/routes/sync.ts and server/src/lib/logger.ts.
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }));

import PrivacyPage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";

afterEach(cleanup);

/** One section's text, by its heading. */
function section(name: string): string {
  render(<ThemeProvider><PrivacyPage /></ThemeProvider>);
  return (screen.getByRole("heading", { name }).closest("section")!.textContent ?? "").replace(/\s+/g, " ").trim();
}

const NAME = "Our server's records, and how long they're kept";

it("says what a record holds, and that an email address isn't in it", () => {
  expect(section(NAME)).toContain(
    "Our server writes a short record when, for example, it refuses a sign-in or a backup, or when a recovery code is replaced: " +
    "the time, what happened, and what your browser or phone says it is. It doesn't write your email address there; at most it writes a code that stands in for it. " +
    "When something fails on the server itself, it writes down the technical error.",
  );
});

it("gives one time for all of them, and names the company that keeps them", () => {
  expect(section(NAME)).toContain(
    "These records, the security and error reports above and the anonymous counts all go into one log. " +
    "Render, the company that runs our server, keeps that log for 7 days.",
  );
});

// docs/plans/lock-kept.md; what's stored and for how long: server/src/lib/signInGuard.ts and server/test/lock-kept.test.ts.
it("says that wrong tries and recent addresses are kept, how, and for how long", () => {
  expect(section(NAME)).toContain(
    "To stop someone guessing a password, our database also counts wrong tries for an account with a backup, and notes which internet addresses signed in to it lately, " +
    "so that a stranger's wrong tries don't keep you out. Emails and addresses are stored there only as codes made with a secret key, never as they are. " +
    "Wrong tries are kept for about a day and addresses for about 30 days, and deleting your account removes them.",
  );
});
