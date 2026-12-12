"use client";
// Net worth breakdown (owner, 2026-12-12): the top of the Net worth card, the total on the left and Assets and Liabilities
// on the right. Tapping either one lists the items behind it, beneath this row.
import type { ReactNode } from "react";
import { useTheme } from "../../contexts/ThemeContext";
import type { DashboardPayload } from "../../lib/computeDashboard";
import { money } from "./format";

const SERIF: React.CSSProperties = { fontFamily: "Georgia, 'Times New Roman', serif" };

export default function NetWorthHead({ netWorth, children }: { netWorth: DashboardPayload["netWorth"]; children: ReactNode }) {
  const T = useTheme();
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
      {children}
      <div className="flex gap-6 text-right">
        <div>
          <p className="text-[10px] uppercase tracking-widest mb-1" style={{ color: T.mute }}>Assets</p>
          <p className="text-xl font-medium tabular-nums" style={{ ...SERIF, color: T.jade }}>{money(netWorth.assets)}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-widest mb-1" style={{ color: T.mute }}>Liabilities</p>
          <p className="text-xl font-medium tabular-nums" style={{ ...SERIF, color: netWorth.liabilities > 0 ? T.coral : T.mute }}>{money(netWorth.liabilities)}</p>
        </div>
      </div>
    </div>
  );
}
