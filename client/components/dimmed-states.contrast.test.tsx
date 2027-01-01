// TODO 162 (owner, 2026-12-07; AUDIT 2.4.208): nothing is dimmed by opacity where it must be read. Each state looks different
// by a chip or the muted colour at full strength:
// - deleted entries: a "Deleted" chip, muted text; ended recurring payments: an "Ended" chip; bought wishlist items: the
//   "Bought" chip; excluded statement rows: a "Not imported" chip;
// - This month's recurring rows, Setup's income sub-line, the error and no-JavaScript paragraphs, the Donut's sub-label: the
//   muted colour, no chip;
// - About's unselected rating stars: outlined (☆) in the muted colour, at least 3:1 (non-text), not ⭐ at 30%.
// And TODO 161's choice 3 follow-up: the glyph buttons show hover by a faint tint of their own colour inside the border
// (`glyph-hover` in globals.css), not by opacity; muted and jade text keep 4.5:1 on it.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import TransactionsScreen from "./screens/TransactionsScreen";
import WishlistScreen from "./screens/WishlistScreen";
import SetupScreen from "./screens/SetupScreen";
import InputPanel from "./InputPanel";
import Donut from "./charts/Donut";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import { THEMES } from "../lib/theme";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../lib/localData";
import { asEnglish } from "../lib/asEnglish.fixture";

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const channel = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]: number[]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const over = (fg: number[], alpha: number, bg: number[]) => [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha));
const THEME_LIST = Object.values(THEMES);
const SURFACES = ["ink", "panel", "panelSoft"] as const;
type Key = "mute" | "jade" | "coral" | "brass" | "text";
/** The worst ratio over the six themes and three surfaces: `fg` on its own colour `tint` at `alpha` (0 for no tint). */
const worstOn = (fg: Key, tint: Key, alpha: number) => Math.min(...THEME_LIST.flatMap((t) => SURFACES.map((s) => ratio(hex(t[fg]), over(hex(t[tint]), alpha, hex(t[s]))))));
const root = (p: string) => asEnglish(fs.readFileSync(path.join(process.cwd(), p), "utf8"));
/** The hover tint's strength, read from globals.css. */
const TINT = Number(root("app/globals.css").match(/\.glyph-hover:hover\s*\{\s*background-color:\s*color-mix\(in srgb,\s*currentColor\s+(\d+)%,\s*transparent\)/)?.[1] ?? NaN) / 100;

it("the arithmetic: each chip, the hover tint, Setup's sub-line, the error pages and the stars hold their bar in all six themes", () => {
  expect(worstOn("coral", "coral", 0x22 / 255), "the Deleted chip").toBeGreaterThanOrEqual(4.5);
  expect(worstOn("mute", "mute", 0x18 / 255), "the Ended and Not imported chips").toBeGreaterThanOrEqual(4.5);
  expect(worstOn("jade", "jade", 0x22 / 255), "the Bought chip").toBeGreaterThanOrEqual(4.5);
  expect(TINT, "the hover tint is in globals.css").toBeGreaterThan(0);
  expect(worstOn("mute", "mute", TINT), "muted glyph text on its hover tint").toBeGreaterThanOrEqual(4.5);
  expect(worstOn("jade", "jade", TINT), "Resume's jade on its hover tint").toBeGreaterThanOrEqual(4.5);
  expect(worstOn("mute", "brass", 0x18 / 255), "Setup's sub-line on the brass banner").toBeGreaterThanOrEqual(4.5);
  expect(ratio(hex("#AAC2BC"), hex("#0B1F1E")), "the error pages' paragraph").toBeGreaterThanOrEqual(4.5);
  expect(worstOn("mute", "mute", 0), "an outlined star, as non-text").toBeGreaterThanOrEqual(3);
  // Visible: the tint stands off the surface it sits on.
  const faintest = Math.min(...THEME_LIST.flatMap((t) => SURFACES.map((s) => ratio(over(hex(t.mute), TINT, hex(t[s])), hex(t[s])))));
  expect(faintest).toBeGreaterThan(1.1);
});

// ── The source ──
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
  for (const r of ["components", "app"]) walk(path.join(process.cwd(), r));
  return out;
}
/** Left dimmed on purpose, each with its reason. */
const ALLOWED: { file: string; near: string; why: string }[] = [
  { file: "components/form/Primitives.tsx", near: "width: 0, height: 0, opacity: 0", why: "a hidden file input, never seen" },
  { file: "app/profile/page.tsx", near: "opacity: importing ? 0.5 : 1", why: "the import label while restoring: its input is disabled then (an inactive control)" },
  { file: "app/profile/page.tsx", near: "rounded-full opacity-60", why: "a theme card's colour dot: decorative" },
  { file: "app/profile/page.tsx", near: "rounded-full opacity-30", why: "a theme card's colour dot: decorative" },
];
it("nothing is dimmed by opacity at rest, inline or by a class, but the listed few", () => {
  const found: string[] = [];
  for (const { file, s } of sources()) {
    for (const m of s.matchAll(/\bopacity:\s*([^,}\n]+)/g)) {
      if (/^1\s*$/.test(m[1])) continue;
      const near = s.slice(Math.max(0, m.index! - 40), m.index! + 40);
      if (!ALLOWED.some((a) => a.file === file && near.includes(a.near))) found.push(`${file}:${s.slice(0, m.index).split("\n").length}: opacity: ${m[1].trim()}`);
    }
    for (const m of s.matchAll(/(?<![\w:![-])opacity-(\d+|\[[^\]]+\])/g)) {
      if (m[1] === "100") continue;
      const near = s.slice(Math.max(0, m.index! - 40), m.index! + 20);
      if (!ALLOWED.some((a) => a.file === file && near.includes(a.near))) found.push(`${file}:${s.slice(0, m.index).split("\n").length}: ${m[0]}`);
    }
  }
  expect(found).toEqual([]);
});

it("the excluded import row, This month's rows, the error pages and the stars, from the source", () => {
  const imp = root("components/ImportStatement.tsx");
  expect(imp).toMatch(/!r\.include\s*&&[\s\S]{0,400}?>Not imported</);
  const tm = root("components/inputpanel/ThisMonthSection.tsx");
  expect(tm).toMatch(/style=\{\{ color: T\.mute \}\}>\{r\.emoji/); // the name, muted
  expect(tm).not.toMatch(/style=\{\{ color: b\.color \}\}>/); // the amount isn't in the bucket's colour
  for (const f of ["app/global-error.tsx", "app/layout.tsx"]) expect(root(f), f).toMatch(/fontSize: 14, color: "#AAC2BC"/);
  const about = root("app/about/page.tsx");
  expect(about).toMatch(/rating !== null && star > rating \? "☆" : "⭐"/);
  expect(about).toMatch(/color: T\.mute/);
});

it("the glyph buttons carry the hover tint, and it applies only where the device can hover", () => {
  const css = root("app/globals.css");
  expect(css).toMatch(/@media \(hover: hover\) and \(pointer: fine\) \{\s*\.glyph-hover:hover \{/);
  const GLYPHS: [string, string, number][] = [
    ["components/inputpanel/DebtsSection.tsx", 'aria-label="Edit debt"', 1], ["components/inputpanel/DebtsSection.tsx", 'aria-label="Delete debt"', 1],
    ["components/inputpanel/EntryRow.tsx", 'aria-label="Edit transaction"', 2], ["components/inputpanel/EntryRow.tsx", 'aria-label="Delete transaction"', 2],
    ["components/inputpanel/GoalsSection.tsx", 'aria-label="Edit goal"', 1], ["components/inputpanel/GoalsSection.tsx", 'aria-label={g.pausedAt ? "Resume goal" : "Pause goal"}', 1],
    ["components/inputpanel/GoalsSection.tsx", 'aria-label="Delete goal"', 1],
    ["components/inputpanel/RecurringSection.tsx", 'aria-label="Edit recurring payment"', 1], ["components/inputpanel/RecurringSection.tsx", 'aria-label="Delete recurring payment"', 1],
    ["components/screens/CategoriesScreen.tsx", 'aria-label={t("Edit {name} category", { name: c.label })}', 1], ["components/screens/CategoriesScreen.tsx", 'aria-label={t("Delete {name} category", { name: c.label })}', 1],
    ["components/screens/DebtsScreen.tsx", 'aria-label="Edit debt"', 1], ["components/screens/GoalsScreen.tsx", 'aria-label="Edit goal"', 2],
    ["components/screens/RecurringScreen.tsx", 'aria-label="Edit recurring payment"', 1], ["components/screens/TransactionsScreen.tsx", 'aria-label="Edit transaction"', 1],
    ["components/form/Primitives.tsx", 'aria-label="Pick date from calendar"', 1],
  ];
  for (const [file, label, n] of GLYPHS) {
    const s = root(file);
    const at: number[] = []; for (let i = s.indexOf(label); i >= 0; i = s.indexOf(label, i + 1)) at.push(i);
    expect(at.length, `${file} ${label}`).toBe(n);
    for (const i of at) {
      const open = s.lastIndexOf("<button", i);
      const cls = s.slice(open, s.indexOf("className=", i) + 200).match(/className="([^"]*)"/)?.[1] ?? "";
      expect(cls.split(/\s+/), `${file} ${label}`).toContain("glyph-hover");
    }
  }
});

// ── Rendered ──
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 9, 14, 12, 0)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const rgb = (h: string) => `rgb(${hex(h).join(", ")})`;
const ANY = (k: Key) => new Set(THEME_LIST.map((t) => rgb(t[k])));
const colourOf = (el: HTMLElement) => { for (let e: HTMLElement | null = el; e; e = e.parentElement) if (e.style.color) return e.style.color; return ""; };
function noOpacity(box: HTMLElement) {
  for (const e of [box, ...box.querySelectorAll<HTMLElement>("*")]) {
    expect(e.style.opacity === "" || Number(e.style.opacity) >= 1, `inline opacity ${e.style.opacity} on <${e.tagName.toLowerCase()}>`).toBe(true);
    expect(/(?<![\w:![-])opacity-\d/.test(e.getAttribute("class") ?? ""), `an opacity class on <${e.tagName.toLowerCase()}>`).toBe(false);
  }
}
/** A chip: the word, on a tint of its own colour. */
function chip(box: HTMLElement, word: string, colour: Key) {
  const c = within(box).getByText(word);
  expect(ANY(colour).has(c.style.color), `${word}: its colour`).toBe(true);
  expect(c.style.background || c.style.backgroundColor, `${word}: its tint`).not.toBe("");
}

describe("each state looks different by a chip or the muted colour, not by opacity", () => {
  it("deleted entries: a Deleted chip, muted text", () => {
    const del = { id: "t-del", amount: 14, currency: "USD", bucket: "WANTS", description: "Kebab", date: "2026-10-05", deletedAt: "2026-10-06T09:00:00.000Z", updatedAt: "2026-10-06T09:00:00.000Z" } as StoredTransaction;
    const gone = { id: "t-gone", amount: 0, currency: "USD", bucket: "WANTS", description: "", date: "2026-10-04", deletedAt: "2026-10-05T09:00:00.000Z", purgedAt: "2026-10-07T09:00:00.000Z" } as StoredTransaction;
    render(<ThemeProvider><TransactionsScreen financials={{ ...DEFAULT_DATA, transactions: [del, gone] } as LocalFinancials} onChange={vi.fn()} onEdit={vi.fn()} /></ThemeProvider>);
    fireEvent.click(screen.getByRole("button", { name: /Recently deleted/ }));
    const row = screen.getByText("Kebab").closest('div[class*="px-4 py-3"]') as HTMLElement;
    noOpacity(row);
    chip(row, "Deleted", "coral");
    expect(ANY("mute").has(colourOf(screen.getByText("Kebab"))), "the description").toBe(true);
    expect(ANY("mute").has(colourOf(within(row).getByText(/\$14/))), "the amount").toBe(true);
    const purged = screen.getByText("Contents permanently removed").closest('div[class*="px-4 py-3"]') as HTMLElement;
    noOpacity(purged);
    chip(purged, "Deleted", "coral");
  });

  it("an ended recurring payment: an Ended chip, its name muted", () => {
    const d = { ...DEFAULT_DATA, income: 3000, recurring: [{ id: "r-end", name: "Old gym", emoji: "G", amount: 40, currency: "USD", frequency: "monthly", bucket: "WANTS", startDate: "2026-01-10", endDate: "2026-08-10", createdAt: "2026-01-01T00:00:00.000Z" }] } as unknown as LocalFinancials;
    render(<ThemeProvider><InputPanel financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} onEdit={vi.fn()} onPay={vi.fn()} /></ThemeProvider>);
    fireEvent.click(screen.getByText("Manage", { exact: true }).closest("button") as HTMLElement);
    fireEvent.click(screen.getByText("Recurring Payments", { selector: "span" }).closest("button") as HTMLElement);
    const row = screen.getByText(/Old gym/).closest("div.rounded-xl") as HTMLElement;
    noOpacity(row);
    chip(row, "Ended", "mute");
    expect(ANY("mute").has(colourOf(screen.getByText(/Old gym/))), "the name").toBe(true);
  });

  it("a bought wishlist item: the Bought chip, its name muted", () => {
    const d = { ...DEFAULT_DATA, wishlist: [{ id: "w1", name: "Lamp", emoji: "L", price: 80, currency: "USD", priority: "medium", createdAt: "2026-10-01T09:00:00.000Z", boughtAt: "2026-10-10T09:00:00.000Z" }] } as LocalFinancials;
    render(<ThemeProvider><WishlistScreen financials={d} onChange={vi.fn()} /></ThemeProvider>);
    const row = screen.getByText(/Lamp/).closest("div.rounded-2xl") as HTMLElement;
    noOpacity(row);
    chip(row, "Bought", "jade");
    expect(ANY("mute").has(colourOf(screen.getByText(/Lamp/))), "the name").toBe(true);
  });

  it("Setup's income sub-line: muted, at full strength", () => {
    const d = { ...DEFAULT_DATA, income: 0 } as LocalFinancials;
    render(<ThemeProvider><SetupScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} /></ThemeProvider>);
    const line = screen.getByText(/All insights, budgets, and projections/);
    noOpacity(line);
    expect(ANY("mute").has(colourOf(line))).toBe(true);
  });

  it("the Donut's sub-label: its own colour, at full strength", () => {
    render(<Donut segments={[{ value: 1, color: "#336699", label: "A" }]} trackColor="#000000" labelColor="#111111" sublabelColor="#222222" centerLabel="$5" centerSublabel="this month" />);
    const sub = screen.getByText("this month");
    noOpacity(sub);
    expect(sub.style.color).toBe("rgb(34, 34, 34)");
  });
});
