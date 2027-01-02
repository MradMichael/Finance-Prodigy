// TODO 156 (owner, 2026-12-04 and 2026-12-07; AUDIT 2.4.205): a text button faded to 70% on hover falls under 4.5:1 (WCAG 2.2
// AA, 1.4.3). All 36 that did were muted or coral text with no background of their own: the sheets' and dialogs' Cancel, the
// pages' Back, the notices' ✕, Remove, Show and Hide on a password, Import, the recurring row's ✕, Projections' arrows,
// the admin page's. At 70% those colours fall under 4.5:1 on the page, a panel and a soft panel, so every one loses the
// fade, as "+add" (TODO 133) and Edit asset (TODO 145) did. Hover classes apply only where the device can hover
// (hover-on-touch.test.ts): this was a mouse's problem, and at rest nothing changes.
import { it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { THEMES } from "../lib/theme";
import { asEnglish } from "../lib/asEnglish.fixture";

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const channel = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]: number[]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const over = (fg: number[], alpha: number, bg: number[]) => [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha));

it("the arithmetic: muted and coral text faded to 70% fall under 4.5:1 on the page, a panel and a soft panel", () => {
  for (const fg of ["mute", "coral"] as const) for (const bg of ["ink", "panel", "panelSoft"] as const) {
    const worst = Math.min(...Object.values(THEMES).map((t) => ratio(over(hex(t[fg]), 0.7, hex(t[bg])), hex(t[bg]))));
    expect(worst, `${fg} on ${bg}`).toBeLessThan(4.5);
  }
});

it("nothing in the app fades to 70% on hover", () => {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "node_modules") walk(p); continue; }
      if (!/\.tsx?$/.test(e.name) || /\.test\./.test(e.name)) continue;
      fs.readFileSync(p, "utf8").split(/\r?\n/).forEach((line, i) => { if (line.includes("hover:opacity-70")) found.push(`${path.relative(process.cwd(), p).replace(/\\/g, "/")}:${i + 1}`); });
    }
  };
  for (const root of ["components", "app"]) walk(path.join(process.cwd(), root));
  expect(found).toEqual([]);
});

// TODO 160 (owner, 2026-12-07; AUDIT 2.4.206): the 80% and 90% fades, under the same rule. A fade blends the whole control,
// text and fill alike, toward the surface under it, so contrast can only fall. Each control that fades on hover holds 4.5:1
// at its fade on the surface it sits on in all six themes, or it doesn't fade. Read from each tag's own colour tokens: one
// that holds on the page, a panel and a soft panel needs nothing more; one that holds only on the surface it sits on is
// listed with that surface (measured in place, 2026-12-07); one whose colours aren't in its tag is listed with the reason.
// The three `disabled:hover:opacity-40` are on disabled controls, which the contrast rule exempts.
type Token = "ink" | "panel" | "panelSoft" | "line" | "text" | "mute" | "brass" | "jade" | "coral" | "sky";
type Layer = { token: Token | null; alpha: number };
type Surface = "ink" | "panel" | "panelSoft";
const SURFACES: Surface[] = ["ink", "panel", "panelSoft"];

/** A colour expression from a style prop: each branch of a condition as a token and an alpha, or null when it can't be read. */
function layers(expr: string | undefined): Layer[] | null {
  if (expr === undefined) return null;
  const parts = expr.includes("?") ? expr.slice(expr.indexOf("?") + 1).split(":").map((x) => x.trim()) : [expr.trim()];
  const out: Layer[] = [];
  for (const p of parts) {
    if (p === '"transparent"') { out.push({ token: null, alpha: 0 }); continue; }
    const m = p.match(/^T\.(\w+)(?:\s*\+\s*"([0-9A-Fa-f]{2})")?$/);
    if (!m) return null;
    out.push({ token: m[1] as Token, alpha: m[2] ? parseInt(m[2], 16) / 255 : 1 });
  }
  return out;
}

/** The worst ratio over the six themes: text `fg` on fill `bg`, the whole faded to `fade` over `surface`. */
function worst(fg: Layer[], bg: Layer[], fade: number, surfaces: Surface[]): number {
  let w = Infinity;
  for (const t of Object.values(THEMES) as unknown as Record<Token, string>[]) for (const s of surfaces) for (const f of fg) for (const b of bg) {
    const P = hex(t[s]);
    const B = b.token ? over(hex(t[b.token]), b.alpha, P) : P;
    const F = over(hex(t[f.token!]), f.alpha, B);
    w = Math.min(w, ratio(over(F, fade, P), over(B, fade, P)));
  }
  return w;
}

type Faded = { at: string; file: string; fade: number; tag: string | null; near: string };
/** Every 80% or 90% hover fade in components/ and app/: the JSX tag it's on, or null when the class sits in a constant. */
function fadedTags(): Faded[] {
  const found: Faded[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "node_modules") walk(p); continue; }
      if (!/\.tsx?$/.test(e.name) || /\.test\./.test(e.name)) continue;
      const s = fs.readFileSync(p, "utf8");
      const file = path.relative(process.cwd(), p).replace(/\\/g, "/");
      for (const m of s.matchAll(/(?<!disabled:)hover:!?opacity-(80|90)\b/g)) {
        const at = `${file}:${s.slice(0, m.index).split("\n").length}`;
        let start = s.lastIndexOf("<", m.index);
        while (start > 0 && !/[A-Za-z]/.test(s[start + 1])) start = s.lastIndexOf("<", start - 1);
        let depth = 0, i = start, quote: string | null = null;
        for (; i < s.length; i++) {
          const c = s[i];
          if (quote) { if (c === quote && s[i - 1] !== "\\") quote = null; continue; }
          if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
          if (c === "{") depth++; else if (c === "}") depth--; else if (c === ">" && depth === 0) break;
        }
        const inTag = start >= 0 && m.index! > start && m.index! < i;
        const tag = inTag ? s.slice(start, i + 1) : null;
        found.push({ at, file, fade: Number(m[1]) / 100, tag, near: inTag ? s.slice(start, i + 160) : s.slice(m.index! - 120, m.index! + 40) });
      }
    }
  };
  for (const root of ["components", "app"]) walk(path.join(process.cwd(), root));
  return found;
}

/** Holds 4.5:1 only on the surface it sits on, which was measured in place at 1280 (2026-12-07; docs/evidence/pr-49-2026-12-07). */
const ON_SURFACE: { file: string; near: string; surface: Surface }[] = [
  { file: "components/ResetDataPanel.tsx", near: "Reset all data", surface: "panel" }, // Profile's danger zone: 4.69 in Ivory
  { file: "app/profile/page.tsx", near: "Delete account & all data", surface: "panel" },
];

/** Its colours aren't in its tag (a shared constant, a style object, or its children): read by hand, and each keeps its fade. */
const HAND: { file: string; near: string; why: string }[] = [
  { file: "components/form/Primitives.tsx", near: "background: color ?? T.jade, color: T.ink", why: "PrimaryBtn: dark text on a solid jade, brass or coral fill (its callers' colours); holds at 90% on every surface (the arithmetic)" },
  { file: "components/FinancialDashboard.tsx", near: "style={filled}", why: "choiceStyles' filled: dark text on solid jade" },
  { file: "components/inputpanel/RecurringSection.tsx", near: "style={filled}", why: "choiceStyles' filled: dark text on solid jade" },
  { file: "components/screens/RecurringScreen.tsx", near: "style={filled}", why: "choiceStyles' filled: dark text on solid jade" },
  { file: "components/FinancialDashboard.tsx", near: "onNavigate(a.screen as Screen)", why: "Home's alerts: full-strength text; axe passes them hovered, in place" },
  { file: "components/OnboardingChecklist.tsx", near: "onClick={s.action}", why: "a row with its own soft-panel fill; full-strength or muted text (muted on that fill at 90%: 4.54 at worst)" },
  { file: "components/SignOutDialog.tsx", near: "const shape =", why: "used with dark text on solid jade, or full-strength text on a soft panel (main, other)" },
  { file: "app/sign-in/page.tsx", near: "const button =", why: "dark text on solid brass, or muted text with no fill on the sign-in card (a panel) at 90%: 5.00 at worst" },
  { file: "app/profile/page.tsx", near: "onClick={() => setTheme(key)}", why: "each theme card shows that theme's own colours on its own background; axe passes them hovered, in place" },
];

it("the 80% and 90% arithmetic: coloured text at 80% falls under on a panel; full-strength text and solid buttons hold", () => {
  const L = (t: Token, a = 1): Layer[] => [{ token: t, alpha: a }];
  const none: Layer[] = [{ token: null, alpha: 0 }];
  for (const c of ["mute", "brass", "jade", "coral"] as const) expect(worst(L(c), none, 0.8, ["panel"]), `${c} 80% on a panel`).toBeLessThan(4.5);
  expect(worst(L("mute"), none, 0.8, ["ink"]), "muted 80% on the page").toBeLessThan(4.5);
  for (const c of ["brass", "jade", "coral"] as const) expect(worst(L(c), none, 0.8, ["ink"]), `${c} 80% on the page`).toBeGreaterThanOrEqual(4.5);
  expect(worst(L("mute"), L("jade", 0x22 / 255), 0.9, SURFACES), "muted 90% on a jade tint").toBeLessThan(4.5);
  expect(worst(L("jade"), L("jade", 0x22 / 255), 0.8, SURFACES), "a jade chip at 80%").toBeLessThan(4.5);
  for (const fade of [0.8, 0.9]) {
    expect(worst(L("ink"), L("jade"), fade, SURFACES), `dark on jade at ${fade}`).toBeGreaterThanOrEqual(4.5);
    expect(worst(L("ink"), L("brass"), fade, SURFACES), `dark on brass at ${fade}`).toBeGreaterThanOrEqual(4.5);
    expect(worst(L("text"), none, fade, SURFACES), `full-strength text at ${fade}`).toBeGreaterThanOrEqual(4.5);
  }
  // What the hand-read list rests on: PrimaryBtn on coral, a soft-panel row, and the sign-in card.
  expect(worst(L("ink"), L("coral"), 0.9, SURFACES), "dark on coral at 90%").toBeGreaterThanOrEqual(4.5);
  expect(worst(L("mute"), L("panelSoft"), 0.9, SURFACES), "muted on a soft-panel fill at 90%").toBeGreaterThanOrEqual(4.5);
  expect(worst(L("mute"), none, 0.9, ["panel"]), "muted at 90% on a panel").toBeGreaterThanOrEqual(4.5);
});

it("every control that fades on hover at 80% or 90% holds 4.5:1 where it sits, in all six themes", () => {
  const all = fadedTags();
  expect(all.length).toBeGreaterThan(30); // the reader finds them (57 at 90% alone before TODO 160)
  const failures: string[] = [];
  const used = new Set<string>();
  for (const f of all) {
    const hand = HAND.find((h) => f.file === h.file && f.near.includes(h.near));
    if (hand) { used.add(`hand ${hand.file} ${hand.near}`); continue; }
    if (!f.tag) { failures.push(`${f.at}: in a constant, not listed`); continue; }
    const fg = layers(f.tag.match(/\bcolor:\s*([^,}]+)/)?.[1]);
    const bgExpr = f.tag.match(/\bbackground(?:Color)?:\s*([^,}]+)/)?.[1];
    const bg = bgExpr === undefined ? [{ token: null, alpha: 0 }] : layers(bgExpr);
    if (!fg || !bg) { failures.push(`${f.at}: colours not in its tag, not listed`); continue; }
    if (worst(fg, bg, f.fade, SURFACES) >= 4.5) continue;
    const on = ON_SURFACE.find((x) => f.file === x.file && f.near.includes(x.near));
    if (on) { used.add(`on ${on.file} ${on.near}`); const q = worst(fg, bg, f.fade, [on.surface]); if (q < 4.5) failures.push(`${f.at}: ${q.toFixed(2)} on ${on.surface}`); continue; }
    failures.push(`${f.at}: ${worst(fg, bg, f.fade, SURFACES).toFixed(2)} at worst`);
  }
  expect(failures).toEqual([]);
  // Each list entry still matches a control that fades (a stale entry would excuse a future one).
  const stale = [...HAND.map((h) => `hand ${h.file} ${h.near}`), ...ON_SURFACE.map((x) => `on ${x.file} ${x.near}`)].filter((k) => !used.has(k));
  expect(stale).toEqual([]);
});

it('"Record a payment" holds 4.5:1 at rest and hovered: no fade on it, none on the group around it', () => {
  for (const file of ["components/inputpanel/DebtsSection.tsx", "components/screens/DebtsScreen.tsx"]) {
    const s = asEnglish(fs.readFileSync(path.join(process.cwd(), file), "utf8"));
    const at = s.indexOf('aria-label="Record a payment"');
    expect(at, file).toBeGreaterThan(0);
    const open = s.lastIndexOf("<button", at), close = s.indexOf(">", at);
    expect(s.slice(open, close), `${file}: the button`).not.toMatch(/opacity-\d/);
    // The elements around it, up to the row: none dims at rest.
    let depth = 0, k = open;
    const around: string[] = [];
    while (around.length < 2 && k > 0) {
      k = s.lastIndexOf("<", k - 1);
      if (s.startsWith("</", k)) { depth++; continue; }
      const end = s.indexOf(">", k);
      if (s[end - 1] === "/") continue;
      if (depth > 0) { depth--; continue; }
      around.push(s.slice(k, end + 1));
    }
    for (const t of around) expect(t, `${file}: around it`).not.toMatch(/(?<![:\w-])opacity-\d/);
  }
});
