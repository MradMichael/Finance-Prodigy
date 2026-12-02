"use client";

// TODO 152, PR B (owner, 2026-12-02): the two lines a missing figure gets, in one look on every screen. M2: the row's own line
// ("Amount missing: edit or remove", ...). M4: the line under a total naming what it leaves out.
import { useTheme } from "../contexts/ThemeContext";
import { notCountedLine } from "../lib/missing";

/** M2: on the row whose figure is missing, in place of the figure's own line. */
export function MissingRowLine({ text, className = "text-xs" }: { text: string; className?: string }) {
  const T = useTheme();
  return <p className={className} style={{ color: T.coral }}>{text}</p>;
}

/** M4: under a total; nothing when nothing is left out. */
export function NotCountedLine({ names, className = "text-xs mt-2" }: { names: readonly string[]; className?: string }) {
  const T = useTheme();
  if (names.length === 0) return null;
  return <p className={className} style={{ color: T.mute }}>{notCountedLine(names)}</p>;
}
