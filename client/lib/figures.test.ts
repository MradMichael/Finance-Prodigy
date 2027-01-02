// Figures in each language (docs/plans/arabic.md, part 2; the owner's choices 3, 6, 8 and 9 follow the plan's picks): the same
// digits always, English exactly as it was, French as 1 500,50 $, and Arabic held together so the minus stays in front.
import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { dollars, fixed, gained, lowered, inBox, inCurrency, lira, monthLong, monthShort, monthYear, number, percent, signed, symbolShown, withoutGroups, written } from "./figures";
import { speak } from "./words";
import { fmtCur, money } from "../components/screens/shared";
import { noticeMoney } from "./noticeMoney";
import { cycleLabel, type CycleKey } from "./period";

afterEach(() => speak("en", {}));
const SP = "\u202f", ST = "\u00a0";
const seen = (s: string) => s.replace(/[\u2066\u2067\u2069]/g, ""); // the marks take no room on screen
const AMOUNTS = [0, 0.4, -0.4, 1, 12.5, 999.99, 1000, 1500.5, -1500, 89_500, 1_234_567.891, -2336.78];

describe("English is as it was", () => {
  it("every figure", () => {
    for (const n of AMOUNTS) {
      const abs = Math.abs(n), sign = n < 0 ? "-" : "";
      expect(money(n)).toBe(new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n));
      expect(fmtCur(n, "LBP")).toBe(`${sign}L£${abs.toLocaleString("en-US", { maximumFractionDigits: 0 })}`);
      expect(fmtCur(n, "USD")).toBe(`${sign}$${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
      expect(fmtCur(n, "KWD")).toBe(`${sign}KWD ${abs.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`);
      expect(number(n)).toBe(n.toLocaleString("en-US"));
      expect([dollars(n), lira(n)]).toEqual([`${sign}$${abs.toLocaleString("en-US")}`, `${sign}L£${abs.toLocaleString("en-US")}`]);
    }
    expect([noticeMoney(150, "EUR"), fixed(1.5, 2), written("12.5%"), inBox(1500, "5"), inBox(0, "")]).toEqual(["€150", "1.50", "12.5%", "1,500.5", "0."]);
  });
  it("and its months", () => {
    expect([monthShort(9), monthLong(9), monthYear(2026, 9), cycleLabel("2026-09" as CycleKey, 27)]).toEqual(["Sep", "September", "Sept 2026", "27 Sep – 26 Oct"]);
  });
});

describe("French", () => {
  it("puts the sign after, a space between thousands and a comma before the cents", () => {
    speak("fr", {});
    expect([money(1500), fmtCur(-2336.78, "USD"), fmtCur(89_500, "LBP"), fmtCur(30, "KWD"), inCurrency(40, "EUR"), written("12.5%"), number(1_234_567)]).toEqual(
      [`1${SP}500${ST}$`, `-2${SP}336,78${ST}$`, `89${SP}500${ST}LL`, `30,000${ST}KWD`, `40,00${ST}€`, `12,5${ST}%`, `1${SP}234${SP}567`]);
  });
  it("names its months", () => {
    speak("fr", {});
    expect([monthYear(2026, 9), monthLong(8), cycleLabel("2026-09" as CycleKey, 27)]).toEqual(["sept. 2026", "août", "27 sept. – 26 oct."]);
  });
});

describe("Arabic", () => {
  it("keeps the figure's own order, held together, and the lira in its own sign", () => {
    speak("ar", {});
    expect(fmtCur(-1500, "USD")).toBe("\u2066-$1,500.00\u2069");
    expect(fmtCur(-89_500, "LBP")).toBe("\u2067\u2066-89,500\u2069\u00a0ل.ل.\u2069");
    expect([seen(money(1500)), seen(written("12.5%")), symbolShown("L£"), symbolShown("$")]).toEqual(["$1,500", "12.5%", "ل.ل.", "$"]);
  });
  it("names its months as Lebanon does", () => {
    speak("ar", {});
    expect([monthShort(1), monthLong(2), monthYear(2027, 10)]).toEqual(["كانون الثاني", "شباط", "تشرين الأول 2027"]);
  });
});

it("the same digits in all three languages", () => {
  const digits = (s: string) => s.replace(/\D/g, "");
  const figures = () => AMOUNTS.flatMap((n) => [money(n), money(n, 2), ...["USD", "LBP", "EUR", "KWD"].map((c) => fmtCur(n, c)), signed("$", n, 4), number(n), inBox(Math.abs(Math.trunc(n)), "05")]);
  const english = figures().map((s) => [digits(s), s.includes("-")]);
  for (const language of ["fr", "ar"] as const) { speak(language, {}); expect(figures().map((s) => [digits(s), s.includes("-")])).toEqual(english); }
});

it("a share, and a figure that went up", () => {
  const shares = () => [percent(12), percent(12.345, 1), percent(1200, 0), gained(dollars(1500))];
  expect(shares()).toEqual(["12%", "12.3%", "1200%", "+$1,500"]);
  speak("fr", {});
  expect(shares()).toEqual([`12${ST}%`, `12,3${ST}%`, `1200${ST}%`, `+1${SP}500${ST}$`]);
  speak("ar", {});
  expect(shares().map(seen)).toEqual(["12%", "12.3%", "1200%", "+$1,500"]);
  expect(gained(dollars(1500))).toMatch(/^[\u2066\u2067]\+/); // the plus is held with its figure
  expect(lowered(dollars(1500))).toMatch(/^[\u2066\u2067]−/);
});

it("what isn't a figure stays as it is", () => {
  for (const language of ["fr", "ar"] as const) { speak(language, {}); expect(["", "Amount missing", "3 days", "01/02/2027"].map(written)).toEqual(["", "Amount missing", "3 days", "01/02/2027"]); }
});

it("a place in a box is a place in the bare figure", () => {
  for (const [language, before, bare] of [["en", "1,2", "12"], ["fr", `1${SP}500,5`, "1500,5"], ["ar", "1,500.5", "1500.5"]] as const) { speak(language, {}); expect(withoutGroups(before)).toBe(bare); }
});

it("no other file writes its own figures or month names", () => {
  const root = path.join(__dirname, "..");
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(dir, e.name)] : []);
  const own = ["app", "components", "contexts", "lib"].flatMap((d) => files(path.join(root, d)))
    .map((f) => path.relative(root, f).split(path.sep).join("/"))
    .filter((f) => f !== "lib/figures.ts" && !f.startsWith("app/admin/") && /Intl\.NumberFormat|toLocaleString\("en-US"|"Jan", ?"Feb"/.test(fs.readFileSync(path.join(root, f), "utf8")));
  expect(own).toEqual([]);
});
