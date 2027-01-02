"use client";

// Deleted goals, debts, bills, trips and the rest (docs/plans/four-from-the-audit.md, 4), above the deleted entries in
// Transactions' Recently deleted: each can be put back for 30 days, or removed at once.
import type { DeletedItem, LocalFinancials } from "../lib/localData";
import { fmtDate } from "../lib/localData";
import { forgetItem, KIND_NAME, restoreItem } from "../lib/recentlyDeleted";
import { useTheme } from "../contexts/ThemeContext";
import { t } from "../lib/words";

const nameOf = (x: DeletedItem): string => String((x.collection === "moneyLent" ? x.item?.person : x.item?.name) || KIND_NAME[x.collection]);

export default function DeletedItems({ items, financials, onChange }: {
  items: DeletedItem[];
  financials: LocalFinancials;
  onChange: (f: LocalFinancials) => void;
}) {
  const T = useTheme();
  if (items.length === 0) return null;
  return (
    <ul aria-label={t("Deleted goals, debts, bills and more")} className="rounded-2xl overflow-hidden mb-3" style={{ border: `1px solid ${T.line}` }}>
      {items.map((x, i) => {
        const name = nameOf(x);
        return (
          <li key={`${x.collection}-${x.key}`} className="flex flex-wrap items-center gap-3 px-4 py-3" style={{ background: T.panel, borderTop: i > 0 ? `1px solid ${T.line}` : undefined }}>
            <div className="flex-1 min-w-[10rem]">
              <p className="text-sm flex items-center gap-1.5 min-w-0" style={{ color: T.mute }}>
                <span className="truncate">{name}</span>
                <span className="flex-shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full" style={{ background: T.coral + "22", color: T.coral }}>{t("Deleted")}</span>
              </p>
              <p className="text-[10px]" style={{ color: T.mute }}>{t("{kind} · deleted {deleted}", { kind: KIND_NAME[x.collection], deleted: fmtDate(x.deletedAt) })}</p>
            </div>
            <button
              onClick={() => onChange(restoreItem(financials, x.collection, x.key))}
              aria-label={t("Restore {name}", { name })}
              className="text-xs px-2.5 py-1.5 rounded-lg font-medium transition-all hover:opacity-90 flex-shrink-0"
              style={{ background: T.jade, color: T.ink }}
            >
              {t("Restore")}
            </button>
            <button
              onClick={() => { if (confirm(t("Permanently delete {name}? Its details can't be recovered after this.", { name }))) onChange(forgetItem(financials, x.collection, x.key)); }}
              aria-label={t("Delete {name} permanently", { name })}
              className="text-xs px-2.5 py-1.5 rounded-lg font-medium transition-all hover:opacity-90 flex-shrink-0"
              style={{ background: "transparent", border: `1px solid ${T.coral}60`, color: T.coral }}
            >
              {t("Delete permanently")}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
