// TODO 161 (owner, 2026-12-07; AUDIT 2.4.207): nothing is dimmed at rest by opacity where it must be read.
// - Glyph buttons (✎, ✕, ⏸, the date field's 📅) were at 70%: brass and coral fell to 3.29 to 3.67:1 in Ivory. They are held
//   to 4.5:1: the opacity is replaced by the muted colour, which holds at full strength in all six themes, so they still look
//   secondary. Pause/Resume keeps its colours (muted, or jade while paused).
// - A paid-off debt's row was at 65%: its muted lines fell to 2.79 to 2.93:1. No opacity; it looks done through the
//   "Paid off" chip and muted text at full strength (the chip, the balance and "Paid {date}" stay jade).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import DebtsScreen from "./screens/DebtsScreen";
import InputPanel from "./InputPanel";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { THEMES } from "../lib/theme";
import { DEFAULT_DATA, type LocalFinancials, type StoredDebt, type StoredTransaction } from "../lib/localData";
import { asEnglish } from "../lib/asEnglish.fixture";

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const channel = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]: number[]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const over = (fg: number[], alpha: number, bg: number[]) => [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha));
const THEME_LIST = Object.values(THEMES);
const SURFACES = ["ink", "panel", "panelSoft"] as const;

it("the arithmetic: muted and jade at full strength, and the Paid off chip, hold 4.5:1 on every surface in all six themes", () => {
  for (const t of THEME_LIST) for (const s of SURFACES) {
    const P = hex(t[s]);
    expect(ratio(hex(t.mute), P), `${t.name} muted on ${s}`).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(t.jade), P), `${t.name} jade on ${s}`).toBeGreaterThanOrEqual(4.5);
    const chip = over(hex(t.jade), 0x22 / 255, P);
    expect(ratio(hex(t.jade), chip), `${t.name} the chip on ${s}`).toBeGreaterThanOrEqual(4.5);
  }
  // Why the opacity had to go: brass at 70% on a panel, and muted at 65% on a soft panel, in Ivory.
  const iv = THEMES.ivory;
  expect(ratio(over(hex(iv.brass), 0.7, hex(iv.panel)), hex(iv.panel))).toBeLessThan(4.5);
  expect(ratio(over(hex(iv.mute), 0.65, hex(iv.panelSoft)), hex(iv.panelSoft))).toBeLessThan(4.5);
});

// ── The source: every JSX file in components/ and app/ ──
type Src = { file: string; s: string };
function sources(): Src[] {
  const out: Src[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "node_modules") walk(p); continue; }
      if (/\.tsx$/.test(e.name) && !/\.test\./.test(e.name)) out.push({ file: path.relative(process.cwd(), p).replace(/\\/g, "/"), s: fs.readFileSync(p, "utf8") });
    }
  };
  for (const root of ["components", "app"]) walk(path.join(process.cwd(), root));
  return out;
}
/** The end of the tag that opens at `start` (quotes, braces, and comments inside braces skipped). */
function tagEnd(s: string, start: number): number {
  let depth = 0, quote: string | null = null;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === quote && s[i - 1] !== "\\") quote = null; continue; }
    // An onClick's own comments can hold apostrophes (Delete recurring payment's do): read as comments, not quotes.
    if (depth > 0 && s.startsWith("//", i)) { i = s.indexOf("\n", i); continue; }
    if (depth > 0 && s.startsWith("/*", i)) { i = s.indexOf("*/", i) + 1; continue; }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if (c === "{") depth++; else if (c === "}") depth--; else if (c === ">" && depth === 0) return i;
  }
  return s.length;
}
/** The opening tags of the elements around the tag at `open`, nearest first, up to `levels`. */
function around(s: string, open: number, levels: number): string[] {
  const out: string[] = [];
  let depth = 0, k = open;
  while (out.length < levels && k > 0) {
    let j = k - 1;
    while (j >= 0 && !(s[j] === "<" && /[A-Za-z/]/.test(s[j + 1] ?? ""))) j--;
    if (j < 0) break;
    k = j;
    if (s[j + 1] === "/") { depth++; continue; }
    const end = tagEnd(s, j);
    if (s[end - 1] === "/") continue; // self-closing
    if (depth > 0) { depth--; continue; }
    out.push(s.slice(j, end + 1));
  }
  return out;
}
const AT_REST = /(?<![\w:![-])opacity-(\d+|\[[^\]]+\])/;

it("no button is dimmed at rest by an opacity class, on it or on the two elements around it", () => {
  const found: string[] = [];
  for (const { file, s } of sources()) {
    for (const m of s.matchAll(/<button\b/g)) {
      const tag = s.slice(m.index!, tagEnd(s, m.index!) + 1);
      const line = s.slice(0, m.index).split("\n").length;
      if (AT_REST.test(tag)) found.push(`${file}:${line}: the button`);
      for (const a of around(s, m.index!, 2)) if (AT_REST.test(a)) found.push(`${file}:${line}: around it, ${a.slice(0, 60).replace(/\s+/g, " ")}`);
    }
  }
  expect([...new Set(found)]).toEqual([]);
});

it("no hover fade to a value written in brackets (TODO 160's reader saw only 80% and 90%)", () => {
  const found = sources().flatMap(({ file, s }) => (s.match(/hover:!?opacity-\[[^\]]+\]/g) ?? []).map((m) => `${file}: ${m}`));
  expect(found).toEqual([]);
});

it("each glyph button is muted, not dimmed: its colour, and no opacity on hover either", () => {
  // [file, the label as written, how many, the colour it must have]
  const GLYPHS: [string, string, number, string][] = [
    ["components/inputpanel/DebtsSection.tsx", 'aria-label="Edit debt"', 1, "T.mute"],
    ["components/inputpanel/DebtsSection.tsx", 'aria-label="Delete debt"', 1, "T.mute"],
    ["components/inputpanel/EntryRow.tsx", 'aria-label="Edit transaction"', 2, "T.mute"],
    ["components/inputpanel/EntryRow.tsx", 'aria-label="Delete transaction"', 2, "T.mute"],
    ["components/inputpanel/GoalsSection.tsx", 'aria-label="Edit goal"', 1, "T.mute"],
    ["components/inputpanel/GoalsSection.tsx", 'aria-label={g.pausedAt ? "Resume goal" : "Pause goal"}', 1, "g.pausedAt ? T.jade : T.mute"],
    ["components/inputpanel/GoalsSection.tsx", 'aria-label="Delete goal"', 1, "T.mute"],
    ["components/inputpanel/RecurringSection.tsx", 'aria-label="Edit recurring payment"', 1, "T.mute"],
    ["components/inputpanel/RecurringSection.tsx", 'aria-label="Delete recurring payment"', 1, "T.mute"],
    ["components/screens/CategoriesScreen.tsx", 'aria-label={t("Edit {name} category", { name: c.label })}', 1, "T.mute"],
    ["components/screens/CategoriesScreen.tsx", 'aria-label={t("Delete {name} category", { name: c.label })}', 1, "T.mute"],
    ["components/screens/DebtsScreen.tsx", 'aria-label="Edit debt"', 1, "T.mute"],
    ["components/screens/GoalsScreen.tsx", 'aria-label="Edit goal"', 2, "T.mute"],
    ["components/screens/RecurringScreen.tsx", 'aria-label="Edit recurring payment"', 1, "T.mute"],
    ["components/screens/TransactionsScreen.tsx", 'aria-label="Edit transaction"', 1, "T.mute"],
    ["components/form/Primitives.tsx", 'aria-label="Pick date from calendar"', 1, "T.mute"],
  ];
  for (const [file, label, n, colour] of GLYPHS) {
    const s = asEnglish(fs.readFileSync(path.join(process.cwd(), file), "utf8"));
    const at = [...s.matchAll(new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))].map((m) => m.index!);
    expect(at.length, `${file} ${label}`).toBe(n);
    for (const i of at) {
      const open = s.lastIndexOf("<button", i);
      const tag = s.slice(open, tagEnd(s, open) + 1);
      expect(tag.match(/\bcolor:\s*([^,}]+)/)?.[1].trim(), `${file} ${label}: its colour`).toBe(colour);
      expect(tag, `${file} ${label}: no opacity`).not.toMatch(/opacity-/);
    }
  }
});

// ── A paid-off debt, rendered: the lira loan corrected to 0 (from debt-paid-off.screens.test.tsx), and a Visa still owed ──
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 9, 14, 12, 0)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const VISA = { id: "d-visa", name: "Visa", openingBalance: 1200, balance: 1200, apr: 24, minPayment: 50, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" } as StoredDebt;
const LOAN = { id: "d-loan", name: "Family loan", openingBalance: 8_950_000, balance: 8_950_000, apr: 0, minPayment: 895_000, currency: "LBP", createdAt: "2026-01-01T00:00:00.000Z" } as StoredDebt;
const correct = (debt: StoredDebt, delta: number, date: string): StoredTransaction =>
  ({ id: `c-${debt.id}-${date}`, amount: 0, debtAdjustment: delta, currency: debt.currency, bucket: "SAVINGS", description: `Debt correction: ${debt.name}`, date, paymentMethod: "other", debtId: debt.id, createdAt: `${date}T10:00:00.000Z` }) as StoredTransaction;
const DATA = { ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, debts: [VISA, LOAN], transactions: [correct(LOAN, 8_950_000, "2026-10-05")] } as LocalFinancials;

const rgb = (h: string) => `rgb(${hex(h).join(", ")})`;
const ANY = (key: "mute" | "jade" | "text") => new Set(THEME_LIST.map((t) => rgb(t[key])));
/** The colour the text inherits: the nearest inline colour up the tree. */
const colourOf = (el: HTMLElement) => { for (let e: HTMLElement | null = el; e; e = e.parentElement) if (e.style.color) return e.style.color; return ""; };
function noOpacity(box: HTMLElement) {
  for (const e of [box, ...box.querySelectorAll<HTMLElement>("*")]) {
    expect(e.style.opacity === "" || Number(e.style.opacity) >= 1, `inline opacity ${e.style.opacity} on <${e.tagName.toLowerCase()}>`).toBe(true);
    expect(AT_REST.test(e.getAttribute("class") ?? ""), `an opacity class on <${e.tagName.toLowerCase()}>`).toBe(false);
  }
}
function onlyMutedOrJade(box: HTMLElement) {
  const ok = new Set([...ANY("mute"), ...ANY("jade")]);
  for (const e of [box, ...box.querySelectorAll<HTMLElement>("*")]) if (e.style.color) expect(ok.has(e.style.color), `<${e.tagName.toLowerCase()}> "${e.textContent?.slice(0, 30)}" is ${e.style.color}`).toBe(true);
}

describe("a paid-off debt has no opacity, looks done through its chip and muted text", () => {
  it("the Debts screen's card", () => {
    render(<ThemeProvider><DebtsScreen financials={DATA} dashData={computeDashboard(DATA)} onEdit={() => {}} onPay={() => {}} /></ThemeProvider>);
    const card = screen.getByText("Family loan").closest("div.rounded-2xl") as HTMLElement;
    expect(screen.getAllByText("Paid off").some((c) => card.contains(c))).toBe(true);
    noOpacity(card);
    onlyMutedOrJade(card);
    expect(ANY("mute").has(colourOf(screen.getByText("Family loan")))).toBe(true);
    // A debt still owed is as it was: its name in full-strength text.
    expect(ANY("text").has(colourOf(screen.getByText("Visa")))).toBe(true);
  });

  it("My Finances' row", () => {
    render(<ThemeProvider><InputPanel financials={DATA} dashData={computeDashboard(DATA)} onChange={vi.fn()} onEdit={vi.fn()} onPay={vi.fn()} /></ThemeProvider>);
    fireEvent.click(screen.getByText("Manage", { exact: true }).closest("button") as HTMLElement);
    const header = screen.getByText("Debts", { selector: "span" }).closest("button") as HTMLElement;
    if (!screen.queryByText("Family loan")) fireEvent.click(header);
    const row = screen.getByText("Family loan").closest("div.rounded-xl") as HTMLElement;
    expect(row.textContent).toContain("Paid off");
    noOpacity(row);
    onlyMutedOrJade(row);
    expect(ANY("mute").has(colourOf(screen.getByText("Family loan")))).toBe(true);
    expect(ANY("text").has(colourOf(screen.getByText("Visa")))).toBe(true);
  });
});
