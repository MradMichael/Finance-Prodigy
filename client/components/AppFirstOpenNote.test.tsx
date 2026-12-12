// App plan item 8: the first time the phone app opens an account, a note says the app keeps its own copy of the
// data, what backup changes, and how to bring data over from the browser (Download my data, then Import from file
// on Profile). Once dismissed it stays gone for that account on this phone. Never on the website.
import { it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import AppFirstOpenNote, { APP_INTRO, appIntroKey } from "./AppFirstOpenNote";
import { ThemeProvider } from "../contexts/ThemeContext";

beforeEach(() => { localStorage.clear(); vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "app"); });
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

const show = (backupOn: boolean, onOpenProfile = vi.fn()) =>
  render(<ThemeProvider><AppFirstOpenNote userId="u1" backupOn={backupOn} onOpenProfile={onOpenProfile} /></ThemeProvider>);
const note = () => screen.queryByRole("region", { name: APP_INTRO.title });

it("backup off: says the app is a copy of its own and how to bring data over", () => {
  show(false);
  expect(note()?.textContent).toContain(APP_INTRO.off);
});

it("backup on: says changes go to the server", () => {
  show(true);
  expect(note()?.textContent).toContain(APP_INTRO.on);
  expect(note()?.textContent).not.toContain(APP_INTRO.off);
});

it("Got it hides it for good on this phone, for this account", () => {
  show(false);
  fireEvent.click(screen.getByRole("button", { name: APP_INTRO.done }));
  expect(note()).toBeNull();
  expect(localStorage.getItem(appIntroKey("u1"))).not.toBeNull();
  cleanup();
  show(false);
  expect(note()).toBeNull();
});

it("Open Profile goes there and counts as seen", () => {
  const open = vi.fn();
  show(false, open);
  fireEvent.click(screen.getByRole("button", { name: APP_INTRO.profile }));
  expect(open).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem(appIntroKey("u1"))).not.toBeNull();
});

it("another account on the same phone still gets it", () => {
  localStorage.setItem(appIntroKey("u2"), "1");
  show(false);
  expect(note()).not.toBeNull();
});

it("never on the website", () => {
  vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "");
  show(false);
  expect(note()).toBeNull();
});
