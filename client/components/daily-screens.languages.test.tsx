// The daily screens in French and Arabic (docs/plans/arabic.md, part 3): each is drawn in English and in both languages for
// accounts that between them show most of what it says, and no English is left: not in its text, nor in what a screen
// reader hears (names, titles, hints in empty boxes). No place in a sentence is left unfilled either.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { ThemeProvider } from "../contexts/ThemeContext";
import { speak } from "../lib/words";
import { FR } from "../lib/words/fr";
import { AR } from "../lib/words/ar";
import { ACCOUNTS, AT, leftInEnglish } from "../lib/everyWord.fixture";
import { checkEach, everyText, openAll, press } from "./everyWord.fixture";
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
import SetupScreen from "./screens/SetupScreen";
import LbpMistypeDialog from "./LbpMistypeDialog";
import { elsewhere, named } from "./form/typedField";
import { asCycleKey } from "../lib/period";
import { changePaydayPatch, planClose, type LocalFinancials, type StoredTransaction } from "../lib/localData";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));

beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(AT); });
afterEach(() => { speak("en", {}); cleanup(); vi.useRealTimers(); });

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

const setup = (data: LocalFinancials) => <SetupScreen financials={data} dashData={computeDashboard(data)} onChange={vi.fn()} />;
const PAID_INTO = { ...FULL, salaryIntoBalanceId: "b1", cycleStartDay: 27, incomeHistory: [{ ym: "2026-08", value: 1800 }, { ym: "2026-09", value: 1900 }] } as unknown as LocalFinancials;
/** What's behind Setup's small buttons, one at a time: each opens its own question. */
const BEHIND = ["I got paid today", "My salary came early", "Change when your last cycle started", "Start the new cycle that day", "Start it from {period} instead"] as const;
const shownAs = (key: string, period: "this month" | "this cycle") => [key, String(FR[key]), String(AR[key])].map((s, i) => s.replace("{period}", String([period, FR[period], AR[period]][i])));
const openOne = (key: string) => {
  const names = [...shownAs(key, "this month"), ...shownAs(key, "this cycle")];
  const b = [...document.querySelectorAll("button")].find((x) => names.includes(x.textContent!.replace(/[\u2068\u2069]/g, "").trim()));
  if (b) fireEvent.click(b);
  return b !== undefined;
};

it.each([...ACCOUNTS, ["paid on the 27th, into a balance", PAID_INTO] as [string, LocalFinancials]])("Setup: %s", (_, data) => {
  checkEach(() => setup(data));
  for (const key of BEHIND) checkEach(() => setup(data), () => { openOne(key); });
  for (const day of ["1", "5", "22", "28"]) checkEach(() => setup(data), () => type("setup-payday", day));
});

it("Setup's questions are all asked somewhere above, with each way they can go", () => {
  const early = { ...PAID_INTO, salaryArrivals: [{ key: "2026-10", day: "2026-10-18" }] } as unknown as LocalFinancials;
  const waiting = { ...PAID_INTO, ...changePaydayPatch(PAID_INTO, 22) } as LocalFinancials;
  const closed = (key: string, on: string) => ({ ...early, ...planClose(early, asCycleKey(key), [], [], new Date(on)) }) as LocalFinancials;
  const met = new Set<string>();
  for (const data of [PAID_INTO, early, waiting, closed("2026-08", "2026-09-28T12:00:00"), closed("2026-09", "2026-10-28T12:00:00")])
    for (const key of BEHIND) {
      checkEach(() => setup(data), () => { if (openOne(key)) met.add(key); });
      checkEach(() => setup(data), () => { if (openOne(key)) for (const box of document.querySelectorAll<HTMLInputElement>("input[type=date]")) fireEvent.change(box, { target: { value: box.min } }); });
    }
  expect([...met].sort()).toEqual([...BEHIND].sort());
});
