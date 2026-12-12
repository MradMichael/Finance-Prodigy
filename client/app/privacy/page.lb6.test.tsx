// LB6 (caveat approved in session 42; replaced once the warehouse is dropped).
// The old caveat said some older analytics copies were left behind and had to
// be removed by email. LB6 PR 1 drops the warehouse, so after it runs the
// backup copy is the only copy on the server. This page change ships only
// after that migration has run on production; until then the old caveat is
// the true one. Pins the new wording, and that the old caveat is gone.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }));

import PrivacyPage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";

afterEach(cleanup);

const text = () => {
  render(<ThemeProvider><PrivacyPage /></ThemeProvider>);
  return (document.body.textContent ?? "").replace(/\s+/g, " ");
};

describe("LB6: the analytics copies are gone", () => {
  it("no longer says older copies are still on the database or left behind", () => {
    const t = text();
    expect(t).not.toContain("Copies made before it stopped are still on our database.");
    expect(t).not.toContain("One known exception");
    expect(t).not.toContain("email us and we'll delete them by hand");
    expect(t).not.toContain("apart from the exception under Internal analytics");
  });

  it("says the warehouse and every copy in it were deleted, and the backup is the only copy", () => {
    const t = text();
    expect(t).toContain(
      "We have since deleted the warehouse and every copy that was in it, including the ones that deleting an account couldn't reach.",
    );
    expect(t).toContain("The sync backup is now the only copy of your data on our server.");
  });

  it("the deletion section promises removal of the only copy, with no exception", () => {
    expect(text()).toContain("also removes that backup copy, the only copy we keep, from our server automatically");
  });
});
