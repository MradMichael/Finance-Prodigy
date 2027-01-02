"use client";

// TODO 152, PR B3b (owner, 2026-12-03: N4). A month whose stored net worth left out an entry with a missing amount is marked
// (`leftOut`); on the two net-worth charts (Overview's and Journey's) its dot is hollow, a ring with the panel's colour inside,
// told apart from a filled dot without colour, and its tooltip names every entry. A month with nothing left out, or stored
// before B3b, is the filled dot and the tooltip as before. Its own module: Journey's chart reads it, and Overview's chart
// loads after the first paint (../charts.lazy.tsx).
import { useEffect, useState, type ReactNode } from "react";
import { notCountedLine } from "../../lib/missing";
import { money } from "./format";
import { t } from "../../lib/words";

export type NetWorthPoint = { ym: string; value: number; leftOut?: readonly string[] };

/** A point marked incomplete: a list with a name in it. */
export const isMarked = (p: Pick<NetWorthPoint, "leftOut"> | undefined): boolean => Array.isArray(p?.leftOut) && p!.leftOut!.length > 0;

/** The dot: filled as before (r 3, the line's colour); a marked month a ring (r 4, stroke 2) with `hollowFill` inside. */
export function NetWorthDot({ cx, cy, payload, color, hollowFill }: { cx?: number; cy?: number; payload?: NetWorthPoint; color: string; hollowFill: string }) {
  if (cx == null || cy == null) return null;
  const marked = isMarked(payload);
  return (
    <circle
      className="recharts-dot recharts-line-dot"
      cx={cx} cy={cy} r={marked ? 4 : 3}
      fill={marked ? hollowFill : color} stroke={color} strokeWidth={2}
      data-incomplete={marked ? "true" : undefined}
    />
  );
}

/**
 * N4: the tooltip opens by tap on a phone. Seen live (2026-12-03, Edge at 390 with touch): a tap left it hidden on both
 * charts, so where the device can't hover it opens on click (a tap is one), the plan's fallback; a device that can hover
 * keeps hover, as before. Read after the first render (no window on the server), as the entry form reads its pointer.
 */
export function useTooltipTrigger(): "hover" | "click" {
  const [trigger, setTrigger] = useState<"hover" | "click">("hover");
  useEffect(() => {
    try { if (typeof window.matchMedia === "function" && window.matchMedia("(hover: none)").matches) setTrigger("click"); } catch { /* hover, as before */ }
  }, []);
  return trigger;
}

/** The tooltip's figure: as before; for a marked month, then every name ("Incomplete. Not counted, amount missing: ..."). */
export function netWorthTooltipValue(value: number, point: NetWorthPoint | undefined): ReactNode {
  if (!isMarked(point)) return money(value);
  return (<>{money(value)}<span style={{ display: "block", maxWidth: 240, whiteSpace: "normal", marginTop: 4 }}>{t("Incomplete. {line}", { line: notCountedLine(point!.leftOut!) })}</span></>);
}
