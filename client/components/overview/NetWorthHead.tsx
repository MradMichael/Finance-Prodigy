"use client";
// Net worth breakdown (owner, 2026-12-12: "Can you do the where does the asset comes from?"): the top of the Net worth card,
// the total on the left and Assets and Liabilities on the right. Tapping either one lists the items behind it beneath
// this row, each in its own currency with the rate used. The list's figures add up exactly to the figure tapped.
import { useState, type ReactNode } from "react";
import { useTheme } from "../../contexts/ThemeContext";
import type { DashboardPayload } from "../../lib/computeDashboard";
import type { Currency } from "../../lib/localData";
import type { NetWorthItem } from "../../lib/netWorthBreakdown";
import { fmtCur, type Screen } from "../screens/shared";
import { KEPT_IN } from "../../lib/keptIn";
import { rateChangeLine } from "../../lib/rateGainLoss";
import { money } from "./format";
import { number } from "../../lib/figures";
import { t } from "../../lib/words";

const SERIF: React.CSSProperties = { fontFamily: "Georgia, 'Times New Roman', serif" };
const NUMS: React.CSSProperties = { fontVariantNumeric: "tabular-nums" };

type Side = "assets" | "liabilities";

function kindLine(i: NetWorthItem, side: Side): string {
  if (i.kind === "safetyNet") return t("Banked");
  if (i.kind === "goal") return t("Goal, saved so far");
  if (i.kind === "asset") return t("Asset");
  if (i.kind === "debt") return t("Debt");
  return side === "liabilities" ? t("Tracked balance, below zero") : t("Tracked balance");
}

/** In its own currency with the rate used, for anything not in dollars; nothing more for dollars. */
function currencyLine(i: NetWorthItem): string | null {
  if (i.currency === "USD") return null;
  const own = fmtCur(i.native, i.currency as Currency);
  if (i.noRate || i.rate === null) return t("{amount}, no rate set yet, so not counted", { amount: own });
  return t("{amount} at {rate} per $1", { amount: own, rate: number(i.rate, 4) });
}

function ItemsList({ side, items, total }: { side: Side; items: NetWorthItem[]; total: number }) {
  const T = useTheme();
  const title = side === "assets" ? t("What your assets are") : t("What you owe");
  return (
    <div id={`net-worth-${side}`} className="mb-5 rounded-xl p-4" style={{ background: T.panelSoft, border: `1px solid ${T.line}` }}>
      <p className="text-[10px] uppercase tracking-widest mb-3" style={{ color: T.mute }}>{title}</p>
      {items.length === 0 ? (
        <p className="text-sm" style={{ color: T.mute }}>{t("Nothing here yet.")}</p>
      ) : (
        <ul aria-label={side === "assets" ? t("Your assets") : t("Your liabilities")}>
          {items.map((i, n) => {
            const cur = currencyLine(i);
            // A faint line between rows: on a wide screen the amount sits far from its name, and the line keeps the two
            // reading as one row.
            return (
              <li
                key={`${i.kind}-${i.id}`}
                className="flex items-start justify-between gap-3 text-sm py-2.5"
                style={n > 0 ? { borderTop: `1px solid ${T.line}` } : { paddingTop: 0 }}
              >
                <div className="min-w-0">
                  <p style={{ color: T.text }}>{i.name}</p>
                  <p className="text-xs" style={{ color: T.mute }}>{kindLine(i, side)}</p>
                  {cur && <p className="text-xs" style={{ ...NUMS, color: T.mute }}>{cur}</p>}
                  {i.includes && (
                    <p className="text-xs" style={{ ...NUMS, color: T.mute }}>
                      {KEPT_IN.includes(i.includes.map((x) => `${x.name} (${fmtCur(x.native, x.currency as Currency)})`))}
                    </p>
                  )}
                </div>
                <span style={{ ...NUMS, color: i.noRate ? T.mute : T.text, flexShrink: 0 }}>{money(i.shown)}</span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex justify-between pt-3 mt-3 text-sm font-medium" style={{ ...NUMS, borderTop: `1px solid ${T.line}`, color: T.text }}>
        <span>{t("Total")}</span>
        <span>{money(total)}</span>
      </div>
    </div>
  );
}

export default function NetWorthHead({ netWorth, onNavigate, children }: {
  netWorth: DashboardPayload["netWorth"];
  onNavigate?: (screen: Screen) => void;
  children: ReactNode;
}) {
  const T = useTheme();
  const [open, setOpen] = useState<Side | null>(null);
  const { keptUnsaid, keptShort } = netWorth.breakdown;
  /** The screens where each says where it's kept. */
  const places: { screen: Screen; label: string }[] = [
    ...(keptUnsaid.some((x) => x.kind === "safetyNet") ? [{ screen: "setup" as const, label: t("Open Setup") }] : []),
    ...(keptUnsaid.some((x) => x.kind === "goal") ? [{ screen: "goals" as const, label: t("Open Goals") }] : []),
  ];
  const toggle = (side: Side) => setOpen((o) => (o === side ? null : side));
  const figure = (side: Side, label: string, value: number, color: string) => (
    <button
      type="button"
      className="text-end"
      aria-expanded={open === side}
      aria-controls={`net-worth-${side}`}
      onClick={() => toggle(side)}
    >
      <span className="block text-[10px] uppercase tracking-widest mb-1" style={{ color: T.mute }}>
        {label} <span aria-hidden="true">{open === side ? "▴" : "▾"}</span>
      </span>
      <span className="block text-xl font-medium tabular-nums" style={{ ...SERIF, color }}>{money(value)}</span>
    </button>
  );
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        {children}
        <div className="flex gap-6 text-end">
          {figure("assets", t("Assets"), netWorth.assets, T.jade)}
          {figure("liabilities", t("Liabilities"), netWorth.liabilities, netWorth.liabilities > 0 ? T.coral : T.mute)}
        </div>
      </div>
      {/* Cash below zero (docs/plans/cash-recount.md): a recount, not money owed. A draft for the owner's word. */}
      {netWorth.breakdown.recount.map((i) => (
        <p key={`recount-${i.id}`} className="text-xs mb-3" style={{ color: T.brass }}>
          {t("{name} is below zero ({amount}), which cash can't be, so net worth leaves it out. Worth a recount in Balance Check.", { name: i.name, amount: fmtCur(i.native, i.currency as Currency) })}
        </p>
      ))}
      {/* Savings kept in a tracked balance (docs/plans/savings-kept-in.md). Drafts for the owner's word. */}
      {keptUnsaid.length > 0 && (
        <div className="mb-3">
          <p className="text-xs" style={{ color: T.brass }}>{KEPT_IN.twice(keptUnsaid.map((x) => x.name))}</p>
          {onNavigate && (
            <div className="flex flex-wrap gap-2 mt-2">
              {places.map((p) => (
                <button key={p.screen} type="button" onClick={() => onNavigate(p.screen)} className="text-xs px-3 py-1.5 rounded-lg" style={{ border: `1px solid ${T.line}`, color: T.text }}>{p.label}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {keptShort.map((s, n) => (
        <p key={`short-${n}`} className="text-xs mb-3" style={{ color: T.brass }}>{KEPT_IN.short(s.name, money(s.holds), money(s.kept))}</p>
      ))}
      {/* Rate changes since payday (docs/plans/rate-gain-loss.md). A draft for the owner's word. */}
      {netWorth.rateChange && <p className="text-xs mb-3" style={{ color: T.mute }}>{rateChangeLine(netWorth.rateChange)}</p>}
      {open && (
        <ItemsList
          side={open}
          items={open === "assets" ? netWorth.breakdown.assets : netWorth.breakdown.liabilities}
          total={open === "assets" ? netWorth.assets : netWorth.liabilities}
        />
      )}
    </>
  );
}
