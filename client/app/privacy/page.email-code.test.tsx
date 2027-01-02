// The privacy page names the service that sends the codes, and says what it gets (docs/plans/email-code.md). What is sent
// and kept: server/email-script/Code.gs, server/src/lib/emailCheck.ts, and their tests.
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }));

import PrivacyPage from "./page";
import SecurityPage from "../security/page";
import { ThemeProvider } from "../../contexts/ThemeContext";

afterEach(cleanup);
const flat = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
const text = (page: React.ReactNode) => { render(<ThemeProvider>{page}</ThemeProvider>); return flat(document.body.textContent); };

it("says who sends the code, when, and what they get", () => {
  text(<PrivacyPage />);
  const section = flat(screen.getByRole("heading", { name: "Confirming your email" }).closest("section")!.textContent);
  expect(section).toContain(
    "When you sign up, start a backup or ask for it in Profile, ESSA emails you a six-digit code, to check that the address is yours. " +
    "Google sends that email for us, from a Gmail address kept only for ESSA. It gets your email address and the code and, if you use ESSA in French or Arabic, which of the two, and nothing else about you. " +
    "A copy of the message stays in that Gmail account until we delete it.",
  );
});

it("says what our database keeps about it, and until when", () => {
  text(<PrivacyPage />);
  const section = flat(screen.getByRole("heading", { name: "Confirming your email" }).closest("section")!.textContent);
  expect(section).toContain("counts the codes sent and the wrong tries");
  expect(section).toContain("Your address and your internet address are stored there only as codes made with a secret key, and the six digits not at all.");
  expect(section).toContain("If you have a backup, it also keeps that your address was confirmed, until that backup is deleted.");
});

it("neither page claims that nobody else gets anything", () => {
  expect(text(<PrivacyPage />)).toContain("We don't sell your data, or share it beyond the companies that run parts of ESSA for us, such as the ones this page names.");
  cleanup();
  expect(text(<SecurityPage />)).toContain("No selling your data, and no sharing it beyond the companies that run parts of ESSA for us.");
});
