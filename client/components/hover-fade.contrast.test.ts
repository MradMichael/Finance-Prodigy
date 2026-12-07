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
