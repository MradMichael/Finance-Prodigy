// Everything the Overview says from the account's figures (computeDashboard.ts) is in the language on the screen
// (docs/plans/arabic.md, part 3): no English left in it, and no place left unfilled. And English reads as it did.
import { it, expect, afterEach, beforeEach, vi } from "vitest";
import { computeDashboard, monthSummary, monthSpentLine, monthLeftLine } from "./computeDashboard";
import { dollars } from "./figures";
import { speak } from "./words";
import { FR } from "./words/fr";
import { AR } from "./words/ar";
import { ACCOUNTS, AT, leftInEnglish, leftUnfilled } from "./everyWord.fixture";
import type { LocalFinancials } from "./localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(AT); });
afterEach(() => { speak("en", {}); vi.useRealTimers(); });

function said(data: LocalFinancials): string[] {
  const d = computeDashboard(data);
  const month = monthSummary(d.month);
  return [
    d.health.grade, ...d.health.components.flatMap((c) => [c.label, c.detail]), ...d.encouragements, ...d.streaks.flatMap((s) => [s.label, s.message]),
    ...d.budgetPace.flatMap((p) => [p.label, p.message]), ...d.alerts.map((a) => a.message), d.netWorth.tier ?? "", ...d.netWorth.suggestions,
    d.debt.plan?.warning ?? "", d.debt.plan?.debtFreeDateDisplay ?? "", d.periodLabel, d.user.name, ...d.netWorth.breakdown.assets.map((i) => i.name),
    ...(d.month.income > 0 ? [monthSpentLine(month, dollars), monthLeftLine(month, dollars)] : []), // shown only with an income
  ].filter(Boolean);
}

it.each(ACCOUNTS)("%s", (_, data) => {
  const english = said(data);
  expect(english.length).toBeGreaterThan(8);
  expect(leftUnfilled(english)).toEqual([]);
  for (const [language, words] of [["fr", FR], ["ar", AR]] as const) {
    speak(language, words);
    const shown = said(data);
    expect(leftInEnglish(language, shown, english)).toEqual([]);
    expect(leftUnfilled(shown)).toEqual([]);
    expect(shown.length).toBe(english.length);
  }
});
