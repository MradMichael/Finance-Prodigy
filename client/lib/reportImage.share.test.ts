// App plan item 6: in the phone app the monthly report picture goes to the share sheet through the app
// (lib/phoneShare.ts): Android's web view can't share files from the page or download them.
import { it, expect, beforeEach, afterEach } from "vitest";
import { deliverReportImage, setReportShareForTests } from "./reportImage";

const savedTarget = process.env.NEXT_PUBLIC_ESSA_TARGET;
let shared: { name: string; base64?: string; title: string }[];
let answer: "shared" | "cancelled" | "failed";
beforeEach(() => {
  process.env.NEXT_PUBLIC_ESSA_TARGET = "app"; shared = []; answer = "shared";
  setReportShareForTests(async (f) => { shared.push(f); return answer; });
});
afterEach(() => {
  setReportShareForTests(null);
  if (savedTarget === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = savedTarget;
});

const png = () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" });

it("hands the picture's bytes to the share sheet under the report's file name", async () => {
  expect(await deliverReportImage(png(), "essa-report-2026-11.png")).toBe("shared");
  expect(shared).toEqual([{ name: "essa-report-2026-11.png", base64: "iVBORw==", title: "ESSA monthly report" }]);
});

it("says cancelled when the person closes the share sheet", async () => {
  answer = "cancelled";
  expect(await deliverReportImage(png(), "r.png")).toBe("cancelled");
});

it("throws when the phone couldn't share it, so the screen keeps its button for another try", async () => {
  answer = "failed";
  await expect(deliverReportImage(png(), "r.png")).rejects.toThrow();
});
