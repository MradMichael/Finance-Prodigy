// ESSA Test says when a newer file is ready (docs/plans/android-test-build.md, pull request 2).
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import TestAppNotice from "./TestAppNotice";

const url = "https://github.com/MradMichael/Finance-Prodigy/releases/download/phone-test-58/essa-test-58.apk";
const list = [{ tag_name: "phone-test-58", draft: false, assets: [{ name: "essa-test-58.apk", browser_download_url: url }] }];
const ask = vi.fn();
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-26T08:00:00Z") });
  ask.mockReset().mockResolvedValue({ ok: true, json: async () => list });
  vi.stubGlobal("fetch", ask);
  vi.stubEnv("NEXT_PUBLIC_ESSA_TARGET", "app");
  vi.stubEnv("NEXT_PUBLIC_ESSA_TEST_BUILD", "57");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const comeBack = async () => { fireEvent(document, new Event("visibilitychange")); await settle(); };

it("names the newer build and links to its file", async () => {
  render(<TestAppNotice />);
  await settle();
  expect(screen.getByRole("status").textContent).toContain("A newer ESSA Test is ready (58). You have 57.");
  expect(screen.getByRole("link", { name: "Download it" }).getAttribute("href")).toBe(url);
});

it("shows nothing when this is the newest", async () => {
  vi.stubEnv("NEXT_PUBLIC_ESSA_TEST_BUILD", "58");
  render(<TestAppNotice />);
  await settle();
  expect(ask).toHaveBeenCalledTimes(1); // premise: it asked
  expect(screen.queryByRole("status")).toBeNull();
});

it("asks again when the app comes back into view, at most every ten minutes", async () => {
  ask.mockResolvedValue({ ok: true, json: async () => [] });
  render(<TestAppNotice />);
  await settle();
  await comeBack();
  expect(ask).toHaveBeenCalledTimes(1);
  vi.setSystemTime(new Date("2026-12-26T08:10:01Z"));
  ask.mockResolvedValue({ ok: true, json: async () => list });
  await comeBack();
  expect(ask).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("status")).toBeTruthy();
});

it("on the website and in the store app it shows nothing and asks nobody", async () => {
  vi.stubEnv("NEXT_PUBLIC_ESSA_TEST_BUILD", "");
  render(<TestAppNotice />);
  await settle();
  expect(ask).not.toHaveBeenCalled();
  expect(screen.queryByRole("status")).toBeNull();
});
