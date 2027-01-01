"use client";

import { useState } from "react";
import type { LocalFinancials, WishlistItem, Currency } from "../../lib/localData";
import { uid, withRate, buildNewGoal, moneyMaxFor, recordDeletion, isoLocalDay, edited, lbpRateOf, makeToUSDLive, ledgerCodes, liveRateFor } from "../../lib/localData";
import { addMonths } from "../../lib/debtEngine";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, money, fmtCur } from "./shared";
import { Label, FocusInput, MoneyInput, PrimaryBtn, CurrencyToggle } from "../form/Primitives";
import { parseAmount, isMissing, overLimit } from "../../lib/amount";
import { missingReadd } from "../../lib/missing";
import { MissingRowLine, NotCountedLine } from "../MissingLines";
import type { DashboardPayload } from "../../lib/computeDashboard";
import { affordInputsFor, checkAffordability } from "../../lib/affordability";
import { affordHeadline } from "./AffordScreen";
import { t, tn } from "../../lib/words";
import { series } from "../../lib/phrases";

const PRIORITIES: { value: WishlistItem["priority"]; label: string }[] = [
  { value: "high", get label() { return t("High"); } },
  { value: "medium", get label() { return t("Medium"); } },
  { value: "low", get label() { return t("Low"); } },
];

/** As an item's own line says it, in small letters. */
const PRIORITY_NAMES: Record<WishlistItem["priority"], () => string> = { high: () => t("high"), medium: () => t("medium"), low: () => t("low") };

export default function WishlistScreen({
  financials,
  onChange,
  dashData,
}: {
  financials: LocalFinancials;
  onChange: (f: LocalFinancials) => void;
  /** Home's figures, for each item's Can I afford it? answer (docs/plans/wishlist-check.md); no button without them. */
  dashData?: DashboardPayload;
}) {
  const T = useTheme();
  const [emoji, setEmoji] = useState("✨");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [priority, setPriority] = useState<WishlistItem["priority"]>("medium");
  const [savedGoalIds, setSavedGoalIds] = useState<Record<string, boolean>>({});
  const [affordOpen, setAffordOpen] = useState<Record<string, boolean>>({});

  const lbpRate = lbpRateOf(financials);
  const toUSD = makeToUSDLive(financials);
  const wishlist = financials.wishlist ?? [];

  const priorityRank: Record<WishlistItem["priority"], number> = { high: 0, medium: 1, low: 2 };
  const sorted = [...wishlist].sort((a, b) => {
    if (!!a.boughtAt !== !!b.boughtAt) return a.boughtAt ? 1 : -1; // bought sinks to the bottom
    if (priorityRank[a.priority] !== priorityRank[b.priority]) return priorityRank[a.priority] - priorityRank[b.priority];
    return b.createdAt.localeCompare(a.createdAt);
  });
  // TODO 152, PR B (M6): a wish whose price is missing is left out of the total, and named under it.
  const activeTotal = wishlist.filter((w) => !w.boughtAt).reduce((s, w) => s + (isMissing(w.price) ? 0 : toUSD(w.price, w.currency)), 0);
  const priceMissing = wishlist.filter((w) => !w.boughtAt && isMissing(w.price)).map((w) => w.name);
  // Currencies phase 7a: an item in a currency with no rate today counts 0 in the total, so it is named, never silent.
  const hasRate = (code: string | undefined) => liveRateFor(financials, code ?? "USD") !== null;
  const rateMissing = wishlist.filter((w) => !w.boughtAt && !isMissing(w.price) && !hasRate(w.currency)).map((w) => `${w.name} (${w.currency})`);
  const codes = ledgerCodes(financials);
  const priceMax = moneyMaxFor(currency, lbpRate, financials.rates);

  // Wishlist check: an open item with a price, a rate for its currency and an income set can be checked against the month.
  const canCheck = (w: WishlistItem) =>
    !!dashData && (financials.income ?? 0) > 0 && !w.boughtAt && !isMissing(w.price) && hasRate(w.currency);
  function affordAnswer(w: WishlistItem) {
    const r = checkAffordability(affordInputsFor(financials, dashData!, toUSD(w.price ?? 0, w.currency), "once"));
    const tone = r.verdict === "fits" ? T.jade : r.verdict === "save_first" ? T.brass : T.coral;
    return (
      <div role="status" aria-label={t("Can I afford {name}?", { name: w.name })} className="mt-2.5 pt-2.5 text-xs space-y-0.5" style={{ borderTop: `1px solid ${T.line}` }}>
        <p style={{ color: tone }}>{affordHeadline(r, "once")}</p>
        {r.verdict === "fits" && <p className="tabular-nums" style={{ color: T.mute }}>{t("Left this cycle after it: {amount}", { amount: money(r.leftAfter) })}</p>}
        {r.verdict === "save_first" && r.monthsToSave !== null && (
          <p style={{ color: T.mute }}>{tn(r.monthsToSave, "About {n} month of your savings.", "About {n} months of your savings.")}</p>
        )}
      </div>
    );
  }

  function addItem() {
    const trimmed = name.trim();
    const parsedPrice = parseAmount(price);
    if (!trimmed || parsedPrice === null || parsedPrice <= 0) return;
    const now = new Date().toISOString();
    const item: WishlistItem = {
      id: uid(), name: trimmed, emoji: emoji || "✨", price: parsedPrice, currency, priority,
      ...withRate(currency, lbpRate),
      // SYNC-1 step 2: every edit is stamped, so a merge keeps the later one.
      createdAt: now, updatedAt: now,
    };
    onChange({ ...financials, wishlist: [...wishlist, item] });
    setName(""); setPrice(""); setEmoji("✨"); setPriority("medium");
  }

  function toggleBought(id: string) {
    onChange({
      ...financials,
      wishlist: wishlist.map((w) => {
        if (w.id !== id) return w;
        const now = new Date().toISOString();
        return { ...w, boughtAt: w.boughtAt ? undefined : now, updatedAt: now };
      }),
    });
  }

  function deleteItem(id: string) {
    if (!confirm(t("Delete this wishlist item?"))) return;
    // SYNC-1 step 2: recorded, so the deletion reaches the other devices instead of the item coming back from them.
    onChange({ ...financials, wishlist: wishlist.filter((w) => w.id !== id), deletedKeys: recordDeletion(financials, "wishlist", id) });
  }

  // Bridges to the existing Goals feature instead of reinventing savings-
  // toward-a-purchase tracking -- a wishlist item you're serious about
  // becomes a real goal (6 months out by default, editable like any other
  // goal afterward) with one click, in the item's own native currency
  // (store-native/convert-at-use, same as everywhere else -- see
  // localData.ts). The rate is captured fresh at goal-creation time, not
  // copied from the wishlist item's own lbpRateAtEntry -- same precedent
  // as buildRecurringPaymentLog: "the rate at which this was entered"
  // means the rate at the moment of *this* action.
  function saveTowardGoal(item: WishlistItem) {
    if (isMissing(item.price)) return; // TODO 152, PR B: no goal from a missing price (the button isn't shown)
    // TIME-03: clamped to the target month's last day (31 Aug + 6 months is
    // 28 Feb, not 3 Mar). TIME-02: dated by the LOCAL day below.
    const targetDate = addMonths(new Date(), 6);
    // S4 (session 55): built by buildNewGoal, shared with My Finances. Progress starts from nothing (plan H 5a).
    const goal = buildNewGoal({
      name: item.name, emoji: item.emoji, targetAmount: item.price, openingAmount: 0,
      currency: item.currency, targetDate: isoLocalDay(targetDate),
    }, lbpRate);
    onChange({ ...financials, goals: [...financials.goals, edited(goal)] });
    setSavedGoalIds((s) => ({ ...s, [item.id]: true }));
  }

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-6">

        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
          <h1 className="text-3xl mt-1" style={SERIF}>{t("Wishlist")}</h1>
          <p className="text-sm mt-2" style={{ color: T.mute }}>{t("Things you want, before they become things you're saving for.")}</p>
        </div>

        {activeTotal > 0 && (
          <div className="rounded-2xl px-5 py-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>{t("Wishlist total")}</p>
            <p className="text-2xl font-medium tabular-nums mt-0.5" style={{ ...SERIF, color: T.text }}>{money(activeTotal)}</p>
            <NotCountedLine names={priceMissing} />
            <NoRateLine names={rateMissing} />
          </div>
        )}
        {activeTotal <= 0 && <NotCountedLine names={priceMissing} className="text-sm" />}
        {activeTotal <= 0 && <NoRateLine names={rateMissing} className="text-sm" />}

        {/* Add item */}
        <div className="rounded-2xl p-5 space-y-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.mute }}>{t("Add to wishlist")}</p>
          <div className="flex gap-2">
            <div style={{ width: 68 }}>
              <Label htmlFor="wish-emoji">{t("Emoji")}</Label>
              <FocusInput id="wish-emoji" value={emoji} onChange={(e) => setEmoji(e.target.value)} />
            </div>
            <div className="flex-1">
              <Label htmlFor="wish-name">{t("Name")}</Label>
              <FocusInput id="wish-name" value={name} placeholder={t("Noise-cancelling headphones…")} onChange={(e) => setName(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="wish-price">{t("Price")}</Label>
              <MoneyInput id="wish-price" value={price} onChange={setPrice} placeholder="0" max={priceMax} />
            </div>
            <div>
              <Label>{t("Currency")}</Label>
              <CurrencyToggle value={currency} onChange={setCurrency} codes={codes} />
            </div>
          </div>
          <div>
            <Label>{t("Priority")}</Label>
            <div className="grid grid-cols-3 gap-2">
              {PRIORITIES.map((p) => (
                <button
                  key={p.value}
                  onClick={() => setPriority(p.value)}
                  aria-pressed={priority === p.value}
                  className="py-2 rounded-xl text-xs font-medium transition-all"
                  style={{
                    background: priority === p.value ? T.jade + "22" : T.panelSoft,
                    border: `1px solid ${priority === p.value ? T.jade : T.line}`,
                    color: priority === p.value ? T.jade : T.mute,
                  }}
                >{p.label}</button>
              ))}
            </div>
          </div>
          <PrimaryBtn onClick={addItem} color={T.brass} disabled={!name.trim() || !price || overLimit(price, priceMax)}>{t("+ Add to wishlist")}</PrimaryBtn>
        </div>

        {/* List */}
        {sorted.length === 0 ? (
          <div className="text-center py-16">
            <p className="text-2xl mb-2">✨</p>
            <p className="text-sm" style={{ color: T.mute }}>{t("Nothing on your wishlist yet.")}</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {sorted.map((w) => {
              const priorityColor = w.priority === "high" ? T.coral : w.priority === "medium" ? T.brass : T.mute;
              return (
                <div
                  key={w.id}
                  className="rounded-2xl px-4 py-3.5"
                  style={{ background: T.panel, border: `1px solid ${T.line}` }}
                >
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                    <div className="min-w-0 sm:flex-1">
                      <p className="text-sm flex items-center gap-1.5 flex-wrap [overflow-wrap:anywhere]" style={{ color: w.boughtAt ? T.mute : T.text }}>
                        {w.emoji} {w.name}
                        {w.boughtAt ? (
                          <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full" style={{ background: T.jade + "22", color: T.jade }}>{t("Bought")}</span>
                        ) : (
                          <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full" style={{ border: `1px solid ${priorityColor}`, color: priorityColor }}>{PRIORITY_NAMES[w.priority]()}</span>
                        )}
                      </p>
                      {isMissing(w.price) ? <MissingRowLine text={missingReadd()} className="text-xs mt-1" /> : (
                      <p className="text-xs mt-1 tabular-nums" style={{ color: T.mute }}>
                        {fmtCur(w.price, w.currency)}
                        {w.currency && w.currency !== "USD" && hasRate(w.currency) && ` · ${money(toUSD(w.price, w.currency))}`}
                      </p>
                      )}
                    </div>
                    <div className="flex gap-1.5 flex-wrap sm:flex-shrink-0 sm:justify-end">
                      {canCheck(w) && (
                        <button
                          onClick={() => setAffordOpen((o) => ({ ...o, [w.id]: !o[w.id] }))}
                          aria-label={`${t("Can I afford it?")} ${w.name}`}
                          aria-expanded={!!affordOpen[w.id]}
                          className="text-[10px] px-2 py-1 rounded-full transition-all"
                          style={{ background: T.brass + "18", color: T.brass }}
                        >{t("Can I afford it?")}</button>
                      )}
                      {!w.boughtAt && !isMissing(w.price) && (
                        <button
                          onClick={() => saveTowardGoal(w)}
                          disabled={savedGoalIds[w.id]}
                          title={t("Create a savings goal for this item")}
                          className="text-[10px] px-2 py-1 rounded-full transition-all disabled:opacity-40"
                          style={{ background: T.jade + "18", color: T.jade }}
                        >{savedGoalIds[w.id] ? t("Goal added ✓") : t("Save toward this")}</button>
                      )}
                      <button
                        onClick={() => toggleBought(w.id)}
                        aria-label={w.boughtAt ? t("Mark as not bought") : t("Mark as bought")}
                        className="text-[10px] px-1.5 py-1 rounded transition-all"
                        style={{ color: T.mute, border: `1px solid ${T.mute}40` }}
                      >{w.boughtAt ? "↺" : "✓"}</button>
                      <button
                        onClick={() => deleteItem(w.id)}
                        aria-label={t("Delete {name} from wishlist", { name: w.name })}
                        className="text-xs px-1"
                        style={{ color: T.coral }}
                      >✕</button>
                    </div>
                  </div>
                  {affordOpen[w.id] && canCheck(w) && affordAnswer(w)}
                </div>
              );
            })}
          </div>
        )}

      </div>
    </main>
  );
}

/** Currencies phase 7a: wishes left out of the total because their currency has no rate yet. Drafted wording. */
function NoRateLine({ names, className = "text-xs mt-2" }: { names: readonly string[]; className?: string }) {
  const T = useTheme();
  if (names.length === 0) return null;
  return <p className={className} style={{ color: T.mute }}>{t("Not counted, no rate for its currency yet: {names}.", { names: series(names) })}</p>;
}
