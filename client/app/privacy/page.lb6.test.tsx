// LB6 (caveat approved in session 42; replaced once LB6's cleanup has run).
// The old caveat said some older analytics copies were left behind and had to
// be removed by email. LB6 PR 1 removes every copy except those of
// protected-domain accounts (the owner chose to keep them for now); those all
// still have their backup, so deleting the account still removes them. Just
// before the cleanup the owner had a one-off archive of the database kept for
// 30 days (until 11 January 2027); deleting an account doesn't reach it, so the
// page says so in both sections. This page change ships only
// after that migration has run on production; until then the old caveat is
// the true one. Pins the new wording, and that the old caveat is gone.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }));

import PrivacyPage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { PRIVACY_UPDATED } from "../../lib/legalDates";

afterEach(cleanup);

const text = () => {
  render(<ThemeProvider><PrivacyPage /></ThemeProvider>);
  return (document.body.textContent ?? "").replace(/\s+/g, " ");
};

describe("LB6: the unreachable analytics copies are gone", () => {
  it("no longer says older copies are still on the database or left behind", () => {
    const t = text();
    expect(t).not.toContain("Copies made before it stopped are still on our database.");
    expect(t).not.toContain("One known exception");
    expect(t).not.toContain("email us and we'll delete them by hand");
    expect(t).not.toContain("apart from the exception under Internal analytics");
  });

  it("says nearly all copies were removed, including the unreachable ones, and the rest go with the account", () => {
    const t = text();
    expect(t).toContain(
      "We have since removed nearly all of them from our live database, including every copy that deleting an account couldn't reach.",
    );
    expect(t).toContain(
      "The few that remain belong to accounts that still have their sync backup, and deleting the account removes them along with it.",
    );
    expect(t).not.toContain("deleted the warehouse and every copy");
  });

  it("names the one-off archive, that deleting an account doesn't reach it, and the date it is deleted", () => {
    const t = text();
    expect(t).toContain(
      "Just before that removal we kept a one-off archive of our database. Deleting your account doesn't reach it; we keep it until 11 January 2027 and then delete it.",
    );
  });

  it("the deletion section promises removal of the backup and what came from it, and names the archive as an exception", () => {
    const t = text();
    expect(t).toContain("also removes that backup copy (and anything derived from it) from our server automatically");
    expect(t).toContain(
      "The one-off archive described under Internal analytics isn't reached by this; it is deleted on 11 January 2027.",
    );
  });
});

describe("LB6: the date at the top is the day the wording last went live", () => {
  it("says when the page was last updated", () => {
    expect(text()).toContain(`Last updated: ${PRIVACY_UPDATED}`);
  });
});
