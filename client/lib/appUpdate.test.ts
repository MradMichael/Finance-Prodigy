// App plan item 7: in the phone app, "Reload ESSA" can't update it; a new version comes from the store.
import { it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { syncStopText, storeUrl, APP_UPDATE } from "./appUpdate";

const saved = process.env.NEXT_PUBLIC_ESSA_TARGET;
afterEach(() => { if (saved === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = saved; });

it("on the website, keeps the website's own sentence (Reload updates it there)", () => {
  delete process.env.NEXT_PUBLIC_ESSA_TARGET;
  expect(syncStopText("newer", "web sentence")).toBe("web sentence");
  expect(syncStopText("outdated", "web sentence 2")).toBe("web sentence 2");
});

it("in the app, says to update from Google Play, for each of the two stops", () => {
  process.env.NEXT_PUBLIC_ESSA_TARGET = "app";
  expect(syncStopText("newer", "web")).toBe(APP_UPDATE.newer);
  expect(syncStopText("outdated", "web")).toBe(APP_UPDATE.outdated);
  for (const s of [APP_UPDATE.newer, APP_UPDATE.outdated]) {
    expect(s).toMatch(/Update ESSA from Google Play/);
    expect(s).not.toMatch(/Reload/);
  }
});

it("links to the app's own Google Play page, by the id the Android app is built with", () => {
  const appId = JSON.parse(readFileSync(join(process.cwd(), "capacitor.config.json"), "utf8")).appId;
  expect(storeUrl()).toBe(`https://play.google.com/store/apps/details?id=${appId}`);
});
