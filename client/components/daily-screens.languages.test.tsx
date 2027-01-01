// The daily screens in French and Arabic (docs/plans/arabic.md, part 3): each is drawn in English and in both languages for
// accounts that between them show most of what it says, and no English is left: not in its text, nor in what a screen
// reader hears (names, titles, hints in empty boxes). No place in a sentence is left unfilled either.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ReactElement } from "react";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { ThemeProvider } from "../contexts/ThemeContext";
import { speak } from "../lib/words";
import { FR } from "../lib/words/fr";
import { AR } from "../lib/words/ar";
import { ACCOUNTS, AT, leftInEnglish, leftUnfilled } from "../lib/everyWord.fixture";
import { computeDashboard } from "../lib/computeDashboard";
import type { LocalFinancials } from "../lib/localData";
import type { Session } from "../lib/auth";
import FinancialDashboard from "./FinancialDashboard";
import DueReminder from "./DueReminder";
import Sidebar from "./shell/Sidebar";
import TopBar from "./shell/TopBar";
import BottomNav from "./shell/BottomNav";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));

beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(AT); });
afterEach(() => { speak("en", {}); cleanup(); vi.useRealTimers(); });

/** Everything on the page a person can read or hear. */
function everyText(): string[] {
  const all: string[] = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) if (!/^(STYLE|SCRIPT)$/.test(walk.currentNode.parentElement?.tagName ?? "")) all.push(walk.currentNode.textContent ?? "");
  for (const el of document.body.querySelectorAll("[aria-label],[title],[placeholder],[alt]"))
    for (const a of ["aria-label", "title", "placeholder", "alt"]) all.push(el.getAttribute(a) ?? "");
  return all.filter((s) => s.trim() !== "");
}

/** Draws it in each language and says what's wrong. `open` presses what hides more of it. */
function checkEach(draw: () => ReactElement, open?: () => void) {
  const shown = (language: "en" | "fr" | "ar") => {
    speak(language, language === "fr" ? FR : language === "ar" ? AR : {});
    render(<ThemeProvider>{draw()}</ThemeProvider>);
    open?.();
    const all = everyText();
    cleanup();
    return all;
  };
  const english = shown("en");
  expect(english.length).toBeGreaterThan(0);
  for (const language of ["fr", "ar"] as const) {
    const all = shown(language);
    expect({ language, left: leftInEnglish(language, all, english) }).toEqual({ language, left: [] });
    expect({ language, unfilled: leftUnfilled(all) }).toEqual({ language, unfilled: [] });
  }
}
/** Presses every closed part open. */
const openAll = () => { for (const b of document.querySelectorAll<HTMLElement>("button[aria-expanded='false']")) fireEvent.click(b); };

it.each(ACCOUNTS)("Overview: %s", (_, data) => {
  checkEach(() => <FinancialDashboard data={computeDashboard(data)} financials={data} onNavigate={vi.fn()} onKeepRate={vi.fn()} onConfirmRecurring={vi.fn()} />, openAll);
});

it("the payment reminder: one due, one late, and several", () => {
  const due = computeDashboard(ACCOUNTS[1][1]).upcomingRenewals;
  const one = (more: object) => [{ ...due[0], ...more }];
  for (const renewals of [one({ dueInDays: 0, overdueCount: 0, dueDate: "2026-10-20" }), one({ dueInDays: -5, overdueCount: 1 }), one({ dueInDays: -35, overdueCount: 2 }), due])
    checkEach(() => <DueReminder renewals={renewals} blocked={false} onConfirm={vi.fn(async () => true)} onReview={vi.fn()} />);
});

it("the menus", () => {
  const session = { userId: "u1", email: "1@2", name: "7 7" } as unknown as Session;
  checkEach(() => <Sidebar screen="overview" setScreen={vi.fn()} session={session} onProfile={vi.fn()} syncStatus="idle" />, openAll);
  checkEach(() => <BottomNav screen="overview" setScreen={vi.fn()} />, openAll);
  for (const syncStatus of ["idle", "syncing", "synced", "offline", "unreachable", "conflict"] as const)
    checkEach(() => <TopBar session={session} onProfile={vi.fn()} onSignOut={vi.fn()} syncStatus={syncStatus} />, openAll);
});

it("finds English that's left, in the text or in a name", () => {
  render(<button aria-label="Close this"><b>Left here</b></button>);
  expect(leftInEnglish("ar", everyText(), [])).toEqual(["Left here", "Close this"]);
  expect(leftInEnglish("fr", everyText(), ["Left here"])).toEqual(["Left here"]);
  expect(screen.getByText("Left here")).toBeTruthy();
});
