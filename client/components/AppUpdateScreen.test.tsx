// App plan item 7: in the phone app, when ESSA has stopped syncing because it's older than the data or than the
// server's minimum, a screen says so and opens Google Play; "Not now" leaves the notice on Home.
import { it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import AppUpdateScreen from "./AppUpdateScreen";
import { ThemeProvider } from "../contexts/ThemeContext";
import { APP_UPDATE, storeUrl } from "../lib/appUpdate";

afterEach(cleanup);
const show = (kind: "newer" | "outdated") => render(<ThemeProvider><AppUpdateScreen kind={kind} /></ThemeProvider>);

it("is a dialog that names the stop and links to Google Play", () => {
  show("outdated");
  const dialog = screen.getByRole("dialog", { name: "Update ESSA" });
  expect(dialog.textContent).toContain(APP_UPDATE.outdated);
  const link = screen.getByRole("link", { name: "Open Google Play" });
  expect(link.getAttribute("href")).toBe(storeUrl());
});

it("says which stop: a backup from a newer version", () => {
  show("newer");
  expect(screen.getByRole("dialog").textContent).toContain(APP_UPDATE.newer);
});

it("Not now closes the screen for this visit", () => {
  show("newer");
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});
