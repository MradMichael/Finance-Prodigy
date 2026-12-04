"use client";

// TODO 152, PR B (owner, 2026-12-02): the two lines a missing figure gets, in one look on every screen. M2: the row's own line
// ("Amount missing: edit or remove", ...). M4: the line under a total naming what it leaves out.
import { useTheme } from "../contexts/ThemeContext";
import { notCountedLine, incompleteMonthLine } from "../lib/missing";

/** M2: on the row whose figure is missing, in place of the figure's own line. */
export function MissingRowLine({ text, className = "text-xs" }: { text: string; className?: string }) {
  const T = useTheme();
  return <p className={className} style={{ color: T.coral }}>{text}</p>;
}

/** TODO 152, PR B3b (N4): under a net-worth chart, a line for each month in it marked incomplete, up to three names (L1). */
export function IncompleteMonthLines({ points, className = "text-xs mt-1" }: { points: readonly { ym: string; leftOut?: readonly string[] }[]; className?: string }) {
  const T = useTheme();
  const marked = points.filter((p) => Array.isArray(p.leftOut) && p.leftOut.length > 0);
  if (marked.length === 0) return null;
  return <>{marked.map((p) => <p key={p.ym} className={className} style={{ color: T.mute }}>{incompleteMonthLine(p.ym, p.leftOut!, 3)}</p>)}</>;
}

/** M4: under a total; nothing when nothing is left out. */
export function NotCountedLine({ names, className = "text-xs mt-2" }: { names: readonly string[]; className?: string }) {
  const T = useTheme();
  if (names.length === 0) return null;
  return <p className={className} style={{ color: T.mute }}>{notCountedLine(names)}</p>;
}
