// The monthly report's picture follows the language's way of reading (docs/plans/arabic.md, part 6): in Arabic each line
// starts at the right and its figure ends at the left. English and French are drawn from the left, as before.
import { it, expect, vi, afterEach } from "vitest";
import { ACCOUNTS, AT } from "../lib/everyWord.fixture";
import { buildMonthlyReport, reportPeriods } from "../lib/monthlyReport";
import { drawReport } from "../lib/reportImage";
import { speak } from "../lib/words";
import { AR } from "../lib/words/ar";
import { FR } from "../lib/words/fr";

afterEach(() => { speak("en", {}); vi.restoreAllMocks(); });

it.each([["en", {}, 72, "ltr"], ["fr", FR, 72, "ltr"], ["ar", AR, 1008, "rtl"]] as const)("%s", (language, words, begin, direction) => {
  const drawn: { text: string; x: number; align: string }[] = [];
  const ctx = { direction: "", textAlign: "", textBaseline: "", font: "", fillStyle: "", fillRect: () => {}, measureText: (s: string) => ({ width: s.length }),
    fillText(text: string, x: number) { drawn.push({ text, x, align: this.textAlign }); } };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as GPUCanvasContext);
  speak(language, words);
  const data = ACCOUNTS[1][1];
  const report = buildMonthlyReport(data, reportPeriods(data, AT)[0], AT);
  drawReport(report, { background: "#fff", text: "#000", mute: "#555", accent: "#050", line: "#ccc" });
  expect(ctx.direction).toBe(direction);
  expect(drawn.filter((d) => d.align === "start").every((d) => d.x === begin)).toBe(true);
  const figures = drawn.filter((d) => d.align === "end");
  expect(figures.length).toBeGreaterThan(0);
  expect(figures.every((d) => d.x === 1080 - begin)).toBe(true);
});
