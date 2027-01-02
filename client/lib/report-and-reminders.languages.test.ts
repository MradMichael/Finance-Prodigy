// What leaves the screens, in French and Arabic (docs/plans/arabic.md, part 6): the printed report, the monthly report's
// picture, the phone's reminders and the message about a loan. No English is left and no place is left unfilled; the
// English is pinned by their own tests. The accounts' names are numbers and signs, so any word is ESSA's.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { computeDashboard } from "./computeDashboard";
import { ACCOUNTS, AT, leftInEnglish, leftUnfilled } from "./everyWord.fixture";
import { lentReminderText } from "./lentReminder";
import type { LocalFinancials } from "./localData";
import { buildMonthlyReport, reportPeriods } from "./monthlyReport";
import { REMINDER_TEXT } from "./phoneReminders";
import { buildReportHtml } from "./printReport";
import { reportImageLines } from "./reportImage";
import { speak } from "./words";
import { AR } from "./words/ar";
import { FR } from "./words/fr";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(AT); });
afterEach(() => { speak("en", {}); vi.useRealTimers(); });

const NAMED = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&middot;": "·" } as Record<string, string>;
/** What a printed page says, piece by piece. */
const printed = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/, "").split(/<[^>]*>/).map((s) => s.replace(/&\w+;|&#39;/g, (c) => NAMED[c] ?? c).trim()).filter(Boolean);
const print = (data: LocalFinancials, options: Parameters<typeof buildReportHtml>[3]) => buildReportHtml("77", data, computeDashboard(data), options);

function inEach(say: () => string[]) {
  const english = say();
  for (const [language, words] of [["fr", FR], ["ar", AR]] as const) {
    speak(language, words);
    const shown = say();
    expect({ language, inEnglish: leftInEnglish(language, shown, english) }).toEqual({ language, inEnglish: [] });
    expect({ language, unfilled: leftUnfilled(shown) }).toEqual({ language, unfilled: [] });
  }
  speak("en", {});
}

it.each(ACCOUNTS)("the printed report: %s", (_, data) => {
  for (const options of [{ detailed: false }, { detailed: true }, { detailed: true, dateFrom: "2026-10-01" }, { detailed: true, dateTo: "2026-10-01" }, { detailed: true, dateFrom: "2026-01-01", dateTo: "2026-01-02" }])
    inEach(() => printed(print(data, options)));
});

it("the printed report reads the way its language does, and in English its page is as it was", () => {
  const page = () => /<html[^>]*>/.exec(print(ACCOUNTS[1][1], { detailed: true }))![0];
  expect(page()).toBe("<html>");
  speak("fr", FR); expect(page()).toBe('<html lang="fr" dir="ltr">');
  speak("ar", AR); expect(page()).toBe('<html lang="ar" dir="rtl">');
  expect(print(ACCOUNTS[1][1], { detailed: true })).toContain("td.num, th.num { text-align: left; }");
});

it("a name with markup in it stays text in every language", () => {
  const data = { ...ACCOUNTS[1][1], debts: [{ ...ACCOUNTS[1][1].debts[0], name: "<b>1</b>" }] } as LocalFinancials;
  for (const [language, words] of [["fr", FR], ["ar", AR]] as const) { speak(language, words); expect(print(data, { detailed: true })).not.toContain("<b>1</b>"); }
});

it.each(ACCOUNTS)("the monthly report's picture: %s", (_, data) => {
  for (const key of reportPeriods(data, AT)) inEach(() => reportImageLines(buildMonthlyReport(data, key, AT)).flatMap((l) => [l.text, l.right ?? ""]).filter(Boolean));
});

it("the phone's reminders, and the message about a loan", () => {
  inEach(() => Object.values(REMINDER_TEXT).map((m) => (typeof m === "function" ? m("*1") : m)));
  inEach(() => [true, false].map((partly) => lentReminderText({ person: "*2", amount: "$40", owed: "$15", date: "01/10/2026", partly })));
});
