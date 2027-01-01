"use client";

import { categoryKey, spentByCategory } from "../../lib/spending";
import { useState } from "react";
import type { LocalFinancials, CategoryRule } from "../../lib/localData";
import { CATEGORIES, allCategories, categoryLabel, categoryIcon, matchCategoryRule, historizedRecurringContribution, uid, moneyEquals, activeTransactions, paydayOf, recordDeletion, edited, makeToUSDOn, makeToUSDLive } from "../../lib/localData";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, money } from "./shared";
import { Label, FocusInput, PrimaryBtn } from "../form/Primitives";
import { useTypedField, elsewhere, elsewhereId, describedBy, ElsewhereLine, elsewhereCleared, named } from "../form/typedField";
import Donut from "../charts/Donut";
import { paydayToday,currentCycleKey, isInCycle, periodNoun } from "../../lib/period";
import CategoryOptions from "../form/CategoryOptions";
import { NotCountedLine } from "../MissingLines";
import { leftOutAmong } from "../../lib/missingEntries";
import { onward, t, tn } from "../../lib/words";
import { bucketName, thisPeriod } from "../../lib/phrases";
import { percent } from "../../lib/figures";

function slugify(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "category";
}

/** T9 (session 33): "—" and the three spending types, by the names the app already uses. */
function UsualSelect({ id, value, onChange, describedBy }: { id: string; value: string; onChange: (v: string) => void; describedBy?: string }) {
  const T = useTheme();
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={describedBy} className="w-full rounded-xl px-3 py-2.5 text-sm"
      style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text, outline: "none" }}>
      <option value="">—</option>
      <option value="NEEDS">{t("Needs")}</option>
      <option value="WANTS">{t("Wants")}</option>
      <option value="SAVINGS">{t("Savings")}</option>
    </select>
  );
}

export default function CategoriesScreen({
  financials,
  onChange,
}: {
  financials: LocalFinancials;
  onChange: (f: LocalFinancials) => void;
}) {
  const T = useTheme();
  const startDay = paydayOf(financials);
  const [newIcon, setNewIcon] = useState("🏷️");
  const [newName, setNewName] = useState("");
  // T9 (owner, session 33, DECISIONS_PENDING 21 (a); "Usually" approved): a custom category's usual type.
  const [newUsual, setNewUsual] = useState("");
  const [scope, setScope] = useState<"month" | "all">("all");
  const [editingValue, setEditingValue] = useState<string | null>(null);
  // TODO 151 (owner-approved 2026-12-07; the plan's rule extended to this inline edit): Edit asset's rule, field by field
  // (components/form/typedField.tsx). An untouched box shows the category as it is now; Save writes only the fields typed
  // that differ from the category at Save, and with nothing changed writes nothing and stamps nothing. A field typed here
  // and also changed on another device says so under it (Q1).
  const editingCat = (financials.customCategories ?? []).find((c) => c.value === editingValue);
  const editIcon = useTypedField(editingCat?.icon ?? "", (v) => v);
  const editName = useTypedField(editingCat?.label ?? "", (v) => v);
  const editUsual = useTypedField<string, string>(editingCat?.usualBucket ?? "", (v) => v);
  // Session 22 (owner): no two categories in a picker may share a label. The label a
  // new name or a rename would repeat, ignoring case and surrounding spaces (approved wording; approved and merged in session 23, 2f5d30c).
  const [nameTaken, setNameTaken] = useState<string | null>(null);
  const [editTaken, setEditTaken] = useState<string | null>(null);
  const [ruleKeyword, setRuleKeyword] = useState("");
  const [ruleCategory, setRuleCategory] = useState("");

  const customCategories = financials.customCategories ?? [];
  const categoryRules = financials.categoryRules ?? [];
  const toUSD = makeToUSDLive(financials);
  // Plan J (merged in session 23, bafa688): each row at the rate in effect on its own day, as the dashboard prices it; this screen used today's rate for every row, past ones too.
  const toUSDOn = makeToUSDOn(financials);

  const labelTaken = (name: string, except?: string) =>
    allCategories(customCategories).find((c) => c.value !== except && c.label.trim().toLowerCase() === name.trim().toLowerCase())?.label ?? null;

  function addCategory() {
    const name = newName.trim();
    if (!name) return;
    const clash = labelTaken(name);
    if (clash) { setNameTaken(clash); return; }
    // "uncategorized" is reserved -- TransactionsScreen/this screen use it as
    // the synthetic grouping key for spend with no category set.
    const taken = new Set(["uncategorized", ...allCategories(customCategories).map((c) => c.value)]);
    const base = slugify(name);
    let value = base, n = 2;
    while (taken.has(value)) { value = `${base}-${n}`; n++; }
    // SYNC-1 step 2: every edit is stamped, so a merge keeps the later one.
    onChange({ ...financials, customCategories: [...customCategories, { value, label: name, icon: newIcon.trim() || "🏷️", updatedAt: new Date().toISOString(), ...(newUsual ? { usualBucket: newUsual as "NEEDS" | "WANTS" | "SAVINGS" } : {}) }] });
    setNewName("");
    setNewUsual("");
    setNewIcon("🏷️");
  }

  function deleteCategory(value: string) {
    if (!confirm(t("Delete this category? Transactions and recurring items already using it will keep showing its name, but you won't be able to pick it for new ones."))) return;
    // SYNC-1 step 2: recorded, so the deletion reaches the other devices.
    onChange({ ...financials, customCategories: customCategories.filter((c) => c.value !== value), deletedKeys: recordDeletion(financials, "customCategories", value) });
  }

  function startEdit(c: { value: string }) {
    setEditingValue(c.value);
    setEditTaken(null);
    editIcon.reset();
    editName.reset();
    editUsual.reset();
  }

  // What Save would write, field by field: undefined is no change.
  const editNameNow = editName.shown.trim();
  const editIconNow = editIcon.shown.trim() || "🏷️";
  const editWrites = {
    name: editingCat && editName.typed !== null && editNameNow !== editingCat.label ? editNameNow : undefined,
    icon: editingCat && editIcon.typed !== null && editIconNow !== editingCat.icon ? editIconNow : undefined,
    usual: editingCat && editUsual.typed !== null && editUsual.typed !== (editingCat.usualBucket ?? "") ? { v: editUsual.typed } : undefined,
  };
  const editLines = {
    name: editingCat && editName.clash(editWrites.name !== undefined) ? elsewhere.text(editingCat.label) : null,
    icon: editingCat && editIcon.clash(editWrites.icon !== undefined) ? elsewhere.emoji(editingCat.icon) : null,
    usual: editingCat && editUsual.clash(editWrites.usual !== undefined)
      ? (editingCat.usualBucket ? elsewhere.choice(bucketName(editingCat.usualBucket)) : elsewhereCleared())
      : null,
  };

  // Renaming only ever touches label/icon, never `value` -- value is the key
  // every existing transaction/recurring item's `category` field points at,
  // so changing it would orphan every past reference instead of relabeling them.
  function saveEdit() {
    if (!editNameNow || !editingValue || !editingCat) return;
    if (Object.values(editWrites).every((w) => w === undefined)) { setEditingValue(null); return; } // nothing changed: nothing written, no edit time
    // Only a name being written can repeat another's; its own name in another case is fine.
    const clash = editWrites.name !== undefined ? labelTaken(editWrites.name, editingValue) : null;
    if (clash) { setEditTaken(clash); return; }
    onChange({
      ...financials,
      customCategories: customCategories.map((c) => {
        if (c.value !== editingValue) return c;
        const { usualBucket: was, ...rest } = c;
        const usual = editWrites.usual ? editWrites.usual.v : (was ?? "");
        return {
          ...rest,
          ...(editWrites.name !== undefined ? { label: editWrites.name } : {}),
          ...(editWrites.icon !== undefined ? { icon: editWrites.icon } : {}),
          updatedAt: new Date().toISOString(),
          ...(usual ? { usualBucket: usual as "NEEDS" | "WANTS" | "SAVINGS" } : {}),
        };
      }),
    });
    setEditingValue(null);
  }

  function addRule() {
    const keyword = ruleKeyword.trim();
    if (!keyword || !ruleCategory) return;
    onChange({ ...financials, categoryRules: [...categoryRules, { id: uid(), keyword, category: ruleCategory, updatedAt: new Date().toISOString() }] });
    setRuleKeyword("");
    setRuleCategory("");
  }

  function deleteRule(id: string) {
    onChange({ ...financials, categoryRules: categoryRules.filter((r) => r.id !== id), deletedKeys: recordDeletion(financials, "categoryRules", id) });
  }

  // Retroactively applies one rule to already-logged transactions/recurring
  // items -- "if null only" still holds (matchCategoryRule is never even
  // called for an entry that already has a category), so this only ever
  // fills gaps, never overwrites a manual choice.
  function applyRuleToExisting(rule: CategoryRule) {
    let count = 0;
    const updatedTx = financials.transactions.map((t) => {
      if (t.category) return t;
      const match = matchCategoryRule(t.description, [rule]);
      if (!match) return t;
      count++;
      return { ...t, category: match };
    });
    const updatedRecurring = (financials.recurring ?? []).map((r) => {
      if (r.category) return r;
      const match = matchCategoryRule(r.name, [rule]);
      if (!match) return r;
      count++;
      return edited({ ...r, category: match });
    });
    if (count === 0) { alert(t("No uncategorized entries matched \"{keyword}\".", { keyword: rule.keyword })); return; }
    onChange({ ...financials, transactions: updatedTx, recurring: updatedRecurring });
    alert(tn(count, "Categorized {n} existing entry.", "Categorized {n} existing entries."));
  }

  // Same categoryBreakdown aggregation TransactionsScreen's "By category"
  // donut uses: INCOME excluded, recurring blended in only for "this month"
  // (summing a recurring item across all of history is a different, fuzzier
  // question than "what did this month cost").
  const currentYm = currentCycleKey(new Date(), startDay);
  const noun = periodNoun(paydayToday(startDay));
  // Phase 2.6.3b: excludes soft-deleted transactions from the category
  // breakdown, same as every other total.
  const activeTx = activeTransactions(financials.transactions);
  const txInScope = scope === "month" ? activeTx.filter((t) => isInCycle(t.date, currentYm, startDay)) : activeTx;
  const totals = new Map<string, number>();
  const bump = (key: string, amt: number) => totals.set(key, (totals.get(key) ?? 0) + amt);
  // Session 19: the shared spending rule (lib/spending.ts): a change-back nets against Wants; income, transfers and other reimbursements stay out.
  for (const [key, amt] of spentByCategory(txInScope, (t) => toUSDOn(t.amount, t.currency, t.date))) bump(key, amt);
  if (scope === "month") {
    for (const r of financials.recurring ?? []) {
      const amt = toUSD(historizedRecurringContribution(r, currentYm, new Date(), startDay), r.currency);
      if (amt > 0) bump(categoryKey(r.category), amt);
    }
  }
  const breakdown = Array.from(totals.entries()).map(([key, value]) => ({ key, value })).sort((a, b) => b.value - a.value);
  const breakdownTotal = breakdown.reduce((s, c) => s + c.value, 0);
  const colors = [T.jade, T.brass, T.sky, T.coral, T.jade + "80", T.brass + "80", T.sky + "80", T.coral + "80", T.mute];

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-6">

        {/* Header */}
        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
          <h1 className="text-3xl mt-1" style={SERIF}>{t("Categories")}</h1>
        </div>

        {/* Add category */}
        <div className="rounded-2xl p-5 space-y-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.mute }}>{t("Add a category")}</p>
          <div className="flex gap-2">
            <div style={{ width: 68 }}>
              <Label htmlFor="new-cat-icon">{t("Emoji")}</Label>
              <FocusInput id="new-cat-icon" value={newIcon} onChange={(e) => setNewIcon(e.target.value)} />
            </div>
            <div className="flex-1">
              <Label htmlFor="new-cat-name">{t("Name")}</Label>
              <FocusInput
                id="new-cat-name" value={newName} placeholder={t("Pet care…")}
                onChange={(e) => { setNewName(e.target.value); setNameTaken(null); }}
                onKeyDown={(e) => e.key === "Enter" && addCategory()}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="new-cat-usual">{t("Usually")}</Label>
            <UsualSelect id="new-cat-usual" value={newUsual} onChange={setNewUsual} />
          </div>
          {nameTaken && <p role="alert" className="text-xs" style={{ color: T.coral }}>{t("There's already a category called {name}.", { name: nameTaken })}</p>}
          <PrimaryBtn onClick={addCategory} color={T.brass} disabled={!newName.trim()}>+ {t("Add category")}</PrimaryBtn>
        </div>

        {/* Custom category list */}
        <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-[10px] uppercase tracking-widest font-semibold mb-3" style={{ color: T.mute }}>{t("Your categories")}</p>
          {customCategories.length === 0 ? (
            <p className="text-sm" style={{ color: T.mute }}>{t("No custom categories yet — add one above to track spending your own way, alongside the built-in ones.")}</p>
          ) : (
            <div className="space-y-2">
              {customCategories.map((c) =>
                editingValue === c.value ? (
                  <div key={c.value} className="rounded-xl p-3 space-y-2.5" style={{ background: T.panelSoft, border: `1px solid ${T.jade}50` }}>
                    {/* Owner, 2026-12-09: a row of narrow boxes says its lines full width under the row, each naming its field. */}
                    <div>
                    <div className="flex gap-2">
                      <div style={{ width: 68 }}>
                        <Label htmlFor="edit-cat-icon">{t("Emoji")}</Label>
                        <FocusInput id="edit-cat-icon" value={editIcon.shown} onChange={(e) => editIcon.set(e.target.value)} aria-describedby={describedBy(editLines.icon && elsewhereId("edit-cat-icon"))} />
                      </div>
                      <div className="flex-1">
                        <Label htmlFor="edit-cat-name">{t("Name")}</Label>
                        <FocusInput
                          id="edit-cat-name" value={editName.shown}
                          onChange={(e) => { editName.set(e.target.value); setEditTaken(null); }}
                          onKeyDown={(e) => e.key === "Enter" && saveEdit()}
                          aria-describedby={describedBy(editLines.name && elsewhereId("edit-cat-name"))}
                        />
                      </div>
                    </div>
                    <ElsewhereLine id={elsewhereId("edit-cat-icon")} text={named(t("Emoji"), editLines.icon)} />
                    <ElsewhereLine id={elsewhereId("edit-cat-name")} text={named(t("Name"), editLines.name)} />
                    </div>
                    <div>
                      <Label htmlFor="edit-cat-usual">{t("Usually")}</Label>
                      <UsualSelect id="edit-cat-usual" value={editUsual.shown} onChange={editUsual.set} describedBy={describedBy(editLines.usual && elsewhereId("edit-cat-usual"))} />
                      <ElsewhereLine id={elsewhereId("edit-cat-usual")} text={editLines.usual} />
                    </div>
                    {editTaken && <p role="alert" className="text-xs" style={{ color: T.coral }}>{t("There's already a category called {name}.", { name: editTaken })}</p>}
                    <div className="flex gap-2">
                      <button onClick={saveEdit} disabled={!editNameNow} className="px-3 py-1.5 rounded-xl text-xs font-semibold hover:opacity-90 disabled:opacity-40" style={{ background: T.jade, color: T.ink }}>{t("Save")}</button>
                      <button onClick={() => setEditingValue(null)} className="px-3 py-1.5 rounded-xl text-xs" style={{ color: T.mute }}>{t("Cancel")}</button>
                    </div>
                  </div>
                ) : (
                  <div
                    key={c.value}
                    className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 group"
                    style={{ background: T.panelSoft, border: `1px solid ${T.line}` }}
                  >
                    <span className="text-sm" style={{ color: T.text }}>{c.icon} {c.label}</span>
                    <div className="flex gap-1.5 flex-shrink-0">
                      <button
                        onClick={() => startEdit(c)}
                        aria-label={t("Edit {name} category", { name: c.label })}
                        className="text-[10px] px-1.5 py-0.5 rounded transition-all glyph-hover"
                        style={{ color: T.mute, border: `1px solid ${T.brass}40` }}
                      >✎</button>
                      <button
                        onClick={() => deleteCategory(c.value)}
                        aria-label={t("Delete {name} category", { name: c.label })}
                        className="text-xs px-1 glyph-hover"
                        style={{ color: T.mute }}
                      >✕</button>
                    </div>
                  </div>
                )
              )}
            </div>
          )}
        </div>

        {/* Built-in categories -- always available, can't be edited/removed;
            shown so it's obvious what already exists before adding a custom
            one that might just duplicate it. */}
        <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-[10px] uppercase tracking-widest font-semibold mb-3" style={{ color: T.mute }}>{t("Built-in categories")}</p>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((c) => (
              <span
                key={c.value}
                className="text-sm px-3 py-1.5 rounded-xl"
                style={{ background: T.panelSoft, color: T.mute, border: `1px solid ${T.line}` }}
              >
                {c.icon} {c.label}
              </span>
            ))}
          </div>
        </div>

        {/* Auto-categorize by keyword */}
        <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-[10px] uppercase tracking-widest font-semibold mb-1" style={{ color: T.mute }}>{t("Auto-categorize by keyword")}</p>
          <p className="text-[11px] mb-3" style={{ color: T.mute }}>
            {t("When a transaction's description contains a keyword below, its category fills in automatically — only if you haven't already picked one yourself.")}
          </p>
          <div className="flex gap-2 mb-3">
            <div className="flex-1">
              <Label htmlFor="rule-keyword">{t("Keyword")}</Label>
              <FocusInput
                id="rule-keyword" value={ruleKeyword} placeholder="Spinneys, Netflix, Uber…"
                onChange={(e) => setRuleKeyword(e.target.value)}
              />
            </div>
            <div className="flex-1">
              <Label htmlFor="rule-category">{t("Category")}</Label>
              <select
                id="rule-category"
                value={ruleCategory}
                onChange={(e) => setRuleCategory(e.target.value)}
                className="w-full rounded-xl px-3 py-2.5 text-sm"
                style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
              >
                <option value="">{t("Choose…")}</option>
                <CategoryOptions customCategories={customCategories} />
              </select>
            </div>
          </div>
          <PrimaryBtn onClick={addRule} color={T.brass} disabled={!ruleKeyword.trim() || !ruleCategory}>+ {t("Add rule")}</PrimaryBtn>

          {categoryRules.length > 0 && (
            <div className="space-y-2 mt-4">
              {categoryRules.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-xl px-3 py-2"
                  style={{ background: T.panelSoft, border: `1px solid ${T.line}` }}
                >
                  <span className="text-sm min-w-0 truncate" style={{ color: T.text }}>
                    <span style={{ color: T.mute }}>&quot;{r.keyword}&quot;</span> {onward()} {categoryIcon(r.category, customCategories)} {categoryLabel(r.category, customCategories)}
                  </span>
                  <div className="flex gap-1.5 flex-shrink-0">
                    <button
                      onClick={() => applyRuleToExisting(r)}
                      title={t("Apply to existing uncategorized transactions and recurring items")}
                      className="text-[10px] px-1.5 py-0.5 rounded transition-all"
                      style={{ color: T.jade, border: `1px solid ${T.jade}40` }}
                    >{t("Apply to past")}</button>
                    <button
                      onClick={() => deleteRule(r.id)}
                      aria-label={t("Delete rule for {keyword}", { keyword: r.keyword })}
                      className="text-xs px-1"
                      style={{ color: T.coral }}
                    >✕</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Spend-by-category monitoring */}
        <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
            <p className="text-xs uppercase tracking-widest font-semibold" style={{ color: T.mute }}>{t("Spend by category")}</p>
            <div className="flex gap-1.5">
              {(["month", "all"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setScope(s)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
                  style={{
                    background: scope === s ? T.brass + "22" : T.panelSoft,
                    border: `1px solid ${scope === s ? T.brass : T.line}`,
                    color: scope === s ? T.brass : T.mute,
                  }}
                >
                  {s === "all" ? t("All time") : noun === "month" ? t("This month") : t("This cycle")}
                </button>
              ))}
            </div>
          </div>
          {moneyEquals(breakdownTotal, 0) ? (
            <p className="text-sm" style={{ color: T.mute }}>{t("No categorized spending yet.")}</p>
          ) : (
            <div className="flex items-center gap-6 flex-wrap">
              <Donut
                segments={breakdown.map((c, i) => ({ value: c.value, color: colors[i % colors.length], label: categoryLabel(c.key, customCategories) }))}
                trackColor={T.line}
                labelColor={T.text} sublabelColor={T.mute}
                centerLabel={money(breakdownTotal)}
                centerSublabel={scope === "month" ? thisPeriod(noun) : t("all time")}
              />
              <div className="flex-1 min-w-[160px] space-y-2.5">
                {breakdown.map((c, i) => (
                  <div key={c.key} className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2" style={{ color: T.text }}>
                      <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: colors[i % colors.length] }} />
                      {categoryIcon(c.key, customCategories)} {categoryLabel(c.key, customCategories)}
                    </span>
                    <span style={{ color: T.mute }}>
                      {money(c.value)} <span style={{ color: T.text }}>· {percent(breakdownTotal > 0 ? Math.round((c.value / breakdownTotal) * 100) : 0)}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* TODO 152, PR B3a (M1): the entries in this scope left out of it. */}
          <NotCountedLine names={leftOutAmong(txInScope, customCategories)} className="text-xs mt-3" />
        </div>

      </div>
    </main>
  );
}
