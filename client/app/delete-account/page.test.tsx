// App plan item 9: Google Play needs a web page where someone can ask to delete their account and data without
// the app. This page says how: in ESSA, on the website by signing in, or by email when neither works; and what
// deleting removes. It needs no sign-in and reads nothing stored.
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }));

import DeleteAccountPage from "./page";
import { DELETE_PAGE } from "../../lib/deleteAccountText";
import PrivacyPage from "../privacy/page";
import { metadata } from "./layout";
import { ThemeProvider } from "../../contexts/ThemeContext";

afterEach(cleanup);
const show = () => render(<ThemeProvider><DeleteAccountPage /></ThemeProvider>);
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

it("has its own title and heading", () => {
  show();
  expect(metadata.title).toBe("Delete your account · ESSA");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Delete your ESSA account");
});

it("gives every way to ask, and what deleting removes", () => {
  show();
  const t = text();
  for (const line of [DELETE_PAGE.inApp, DELETE_PAGE.website, DELETE_PAGE.email, DELETE_PAGE.removes, DELETE_PAGE.stays]) {
    expect(t).toContain(line);
  }
});

it("the email link is the Privacy Policy's contact for deletion requests", () => {
  render(<ThemeProvider><PrivacyPage /></ThemeProvider>);
  const privacyMail = document.querySelector('a[href^="mailto:"]')?.getAttribute("href");
  cleanup();
  show();
  const mail = screen.getByRole("link", { name: DELETE_PAGE.emailLink });
  expect(privacyMail).toBeTruthy();
  expect(mail.getAttribute("href")).toBe(`${privacyMail}?subject=${encodeURIComponent("Delete my ESSA account")}`);
});

it("links to the Privacy Policy for the exceptions, and its links are underlined", () => {
  show();
  expect(screen.getByRole("link", { name: "Privacy Policy" }).getAttribute("href")).toBe("/privacy");
  const inText = Array.from(document.querySelectorAll("p a")) as HTMLElement[];
  expect(inText.length).toBe(2);
  expect(inText.every((a) => a.style.textDecoration.includes("underline"))).toBe(true);
});

it("needs no sign-in: no account, session or data is read", () => {
  localStorage.clear();
  const get = vi.spyOn(Storage.prototype, "getItem");
  show();
  // The theme provider around every page reads its own choice; nothing else is read.
  const keys = get.mock.calls.map((c) => String(c[0])).filter((k) => !/theme/i.test(k));
  expect(keys).toEqual([]);
  get.mockRestore();
});
