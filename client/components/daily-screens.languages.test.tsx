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
import type { Session } from "../lib/auth";
import FinancialDashboard from "./FinancialDashboard";
import DueReminder from "./DueReminder";
import Sidebar from "./shell/Sidebar";
import TopBar from "./shell/TopBar";
import BottomNav from "./shell/BottomNav";
import InputPanel from "./InputPanel";
import EditAssetSheet from "./EditAssetSheet";
import EditDebtSheet from "./EditDebtSheet";
import EditGoalSheet from "./EditGoalSheet";
import EditRecurringSheet from "./EditRecurringSheet";
import EditTransactionSheet from "./EditTransactionSheet";
import PayDebtSheet from "./PayDebtSheet";
import PaidWithDialog from "./PaidWithDialog";
import LbpMistypeDialog from "./LbpMistypeDialog";
import { elsewhere, named } from "./form/typedField";
import type { LocalFinancials, StoredTransaction } from "../lib/localData";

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

const FULL = ACCOUNTS[1][1];
const panel = (data: LocalFinancials, more: object = {}) => <InputPanel financials={data} dashData={computeDashboard(data)} onChange={vi.fn()} onConfirmRecurring={vi.fn()} onEdit={vi.fn()} onPay={vi.fn()} {...more} />;
const type = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
/** A button that starts with this sign, in any language. */
const press = (sign: string) => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent!.startsWith(sign)); if (!b) throw new Error(`no button ${sign}`); fireEvent.click(b); };

it.each(ACCOUNTS)("My Finances, both tabs: %s", (_, data) => {
  checkEach(() => panel(data), openAll);
  checkEach(() => panel(data, { openGoals: true }), openAll);
});

it.each(["🏠", "✨", "💰", "📥", "🔁", "🧾"])("adding an entry of each type, with a card, a loan's words and an old date: %s", (sign) => {
  checkEach(() => panel({ ...FULL, salaryIntoBalanceId: "b1" } as LocalFinancials), () => {
    press(sign);
    type("tx-amount", "2000"); type("tx-desc", "Loan visa bill");
    press("💳"); openAll();
  });
});

it("an entry split across two currencies, and one paid another way", () => {
  checkEach(() => panel(FULL), () => { press("🔗"); fireEvent.click([...document.querySelectorAll("button")].find((b) => /USD.+LBP/.test(b.textContent!) && !b.hasAttribute("aria-pressed"))!); });
});

it("the sheets that edit what's saved", () => {
  const rest = { financials: FULL, onChange: vi.fn(), onClose: vi.fn() };
  for (const g of FULL.goals) checkEach(() => <EditGoalSheet goal={g} {...rest} />);
  for (const d of FULL.debts) checkEach(() => <EditDebtSheet debt={d} {...rest} />);
  checkEach(() => <EditDebtSheet debt={{ ...FULL.debts[0], balance: null, openingBalance: null } as never} {...rest} />);
  checkEach(() => <EditAssetSheet asset={FULL.assets![0]} {...rest} />);
  for (const r of FULL.recurring) checkEach(() => <EditRecurringSheet recurring={r} {...rest} />);
  for (const tx of FULL.transactions.slice(0, 5)) checkEach(() => <EditTransactionSheet transaction={tx} {...rest} />, openAll);
  const linked = (more: object) => ({ ...FULL.transactions[0], ...more }) as StoredTransaction;
  for (const more of [{ bucket: "TRANSFER", borrowedForDebtId: "d1" }, { efAmount: 20 }, { debtId: "d1", debtAdjustment: -5 }, { recurringId: "gone", cycleDate: "2026-10-01" }, { paymentMethod: "card", cardId: "c1" }, { paymentMethod: "other" }])
    checkEach(() => <EditTransactionSheet transaction={linked(more)} {...rest} />, openAll);
  checkEach(() => <PayDebtSheet debt={{ ...FULL.debts[0], name: "Visa" }} {...rest} />, () => { type("pay-debt-amount", "5000"); press("🧾"); });
  checkEach(() => <PayDebtSheet debt={FULL.debts[1]} {...rest} />, () => type("pay-debt-amount", "10"));
});

it("the questions asked on the way", () => {
  checkEach(() => <PaidWithDialog bill="*1" about="$5" cards={FULL.cards ?? []} onPick={vi.fn()} onClose={vi.fn()} />);
  for (const more of [{}, { forGoal: true }, { about: "debt" as const }, { about: "moneyIn" as const }, { currency: "EUR" }])
    checkEach(() => <LbpMistypeDialog amount={400} onFix={vi.fn()} onSave={vi.fn()} {...more} />);
});

it("a field changed on another device", () => {
  const lines = () => [elsewhere.money(5, "USD"), elsewhere.money(null, "USD"), elsewhere.text("#1"), elsewhere.date("2026-10-01"), elsewhere.percent(5), elsewhere.choice("#2"), elsewhere.changed(),
    elsewhere.ends("2026-10-01", null, "USD"), elsewhere.ends(null, 90, "USD"), elsewhere.ends(null, null, "USD"), named("#3", elsewhere.money(5, "USD"))!];
  const english = lines();
  expect(english[0]).toBe("Changed on another device to $5.00 while you were editing. Saving keeps yours.");
  expect(english[10]).toBe("#3: changed on another device to $5.00 while you were editing. Saving keeps yours.");
  for (const [language, words] of [["fr", FR], ["ar", AR]] as const) {
    speak(language, words);
    expect(leftInEnglish(language, lines(), english)).toEqual([]);
  }
});

it("what ESSA names itself is stored in English in every language, as the counting reads it", () => {
  let saved: LocalFinancials | null = null;
  speak("ar", AR);
  render(<ThemeProvider>{panel(FULL, { onChange: (d: LocalFinancials) => { saved = d; } })}</ThemeProvider>);
  press("🔁");
  type("tx-amount", "50");
  type("tx-borrowed-for", "new");
  press("+ إضافة العملية");
  expect(saved!.debts.at(-1)!.name).toBe("Loan");
  expect(saved!.transactions[0].description).toBe("Transfer");
});

it("finds English that's left, in the text or in a name", () => {
  render(<button aria-label="Close this"><b>Left here</b></button>);
  expect(leftInEnglish("ar", everyText(), [])).toEqual(["Left here", "Close this"]);
  expect(leftInEnglish("fr", everyText(), ["Left here"])).toEqual(["Left here"]);
  expect(screen.getByText("Left here")).toBeTruthy();
});
