// The privacy page covers the Android app too (docs/plans/privacy-and-terms.md): where its data is kept, and that
// fingerprint unlock and reminders are off until turned on. Each claim is checked against the code that keeps it.
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }));

import PrivacyPage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEVICE_UNLOCK } from "../../lib/deviceUnlock";
import fs from "node:fs";
import path from "node:path";

afterEach(cleanup);

/** One section's text, by its heading. */
function section(name: string): string {
  render(<ThemeProvider><PrivacyPage /></ThemeProvider>);
  return (screen.getByRole("heading", { name }).closest("section")!.textContent ?? "").replace(/\s+/g, " ").trim();
}

const NAME = "The Android app";
const android = (...p: string[]) => fs.readFileSync(path.join(process.cwd(), "android", "app", "src", "main", ...p), "utf8");

it("says the page covers the app, and that Android's own backups leave the data out", () => {
  expect(section(NAME)).toContain(
    "Where this page says your browser, it means the app too: your data is kept on your phone, encrypted as it is in a browser, " +
    "and ESSA tells Android to leave it out of the phone's own backups and transfers.",
  );
  expect(android("AndroidManifest.xml")).toContain('android:allowBackup="false"');
  const rules = android("res", "xml", "data_extraction_rules.xml");
  for (const kind of ["cloud-backup", "device-transfer"]) {
    expect(rules.slice(rules.indexOf(`<${kind}>`), rules.indexOf(`</${kind}>`))).toContain('<exclude domain="root" path="." />');
  }
});

it("says what fingerprint unlock keeps, and what removes it", () => {
  const t = section(NAME);
  expect(t).toContain("Fingerprint or face unlock is off until you turn it on.");
  expect(t).toContain("Your phone then keeps the keys that open your data, with your name and email address, in its own secure storage, and gives them to ESSA only after a match.");
  expect(t).toContain("ESSA never sees your fingerprint or face.");
  expect(t).toContain("Turning it off, signing out, changing your password or deleting your account on that phone removes what was kept.");
  expect(DEVICE_UNLOCK.offerBody).toContain("Signing out switches it off.");
});

// lib/phoneReminders.test.ts checks the same of the reminders themselves.
it("says reminders stay on the phone, and a bill's reminder has its name and no amount", () => {
  expect(section(NAME)).toContain(
    "Reminders are off until you turn them on. Your phone schedules and shows them by itself, and nothing about them is sent to our server. " +
    "A bill's reminder shows its name on your screen, never its amount.",
  );
});
