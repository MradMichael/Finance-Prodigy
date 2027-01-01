import { spentByBucket } from "./spending";
import type { LocalFinancials, StoredRecurring } from "./localData";
import { paydayOf, BUDGET_RULES, FREQ_LABELS, nominalMonthlyEquivalent, nextConfirmTarget, isCycleConfirmed, categoryLabel, derivedDebtBalance, debtPayoff, activeTransactions, makeToUSDOn, makeToUSDLive } from "./localData";
import { paydayToday, currentCycleKey, cycleLabelLong, periodNoun, dayLabel } from "./period";
import { monthSummary, monthSpentLine, monthLeftLine, type computeDashboard } from "./computeDashboard";
import { todayCalendarDay } from "./calendarDay";
import { amountMissing, isMissing } from "./amount";
import { notCountedLine, debtBalanceMissing, incompleteMonthLine } from "./missing";
import { inCurrency, percent } from "./figures";
import { directionOf } from "./language";
import { currentLanguage, t, tn } from "./words";

type DashboardPayload = ReturnType<typeof computeDashboard>;

/**
 * The report's own content policy (FB-1c, SEC-03), placed in its <head> before
 * anything carrying data. The report opens as an about:blank tab the app
 * writes into, so it inherits the app's policy, and that one allows inline
 * scripts. SEC-02's vector ran in exactly this tab. The report needs no
 * script, image or web font, so this allows none: no script runs here,
 * injected or not. A <meta> policy is always enforced, never report-only.
 * Printing still works, because the opener's onload handler isn't an inline
 * script.
 */
export const REPORT_CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

export interface ReportOptions {
  /** Adds a full transaction ledger (optionally date-scoped) below the summary. The summary cards above always reflect the current live state, not the date range — computeDashboard is inherently "as of now," not re-run for an arbitrary past range. */
  detailed: boolean;
  dateFrom?: string; // YYYY-MM-DD, inclusive
  dateTo?: string;   // YYYY-MM-DD, inclusive
}

/**
 * A self-contained HTML document (inline styles only, no external assets)
 * meant to be opened in a new tab and printed. "Download as PDF" is just
 * "print this to the Save as PDF destination" — every browser already
 * knows how to do that, so this avoids pulling in a PDF-generation library
 * (and the version/bundling risk one already caused elsewhere this
 * session) for something the platform does natively.
 */
export function buildReportHtml(userName: string, data: LocalFinancials, dash: DashboardPayload, options: ReportOptions = { detailed: false }): string {
  const startDay = paydayOf(data);
  // The report has room for the full range, so it gets the long form with
  // years -- a printed page can outlive the month it was printed in, and
  // "27 Dec - 26 Jan" without years is ambiguous once it does.
  const reportPeriod = currentCycleKey(new Date(), startDay);
  // CODE-01 / Q26: English, comma thousands, the sign before the dollar ("-$1,500"); it followed the browser's locale.
  const money = (n: number | null) => isMissing(n) ? amountMissing() : inCurrency(Math.round(n), "USD", 0);
  const generatedAt = dayLabel(new Date()); // DD/MM/YYYY (Q26)
  const ruleLabel = BUDGET_RULES[dash.budgetRule]?.label ?? dash.budgetRule;
  const toUSD = makeToUSDLive(data);
  // 2.4.22: the ledger lists real, dated, past transactions -- unlike the
  // summary cards above (deliberately "as of now," per this function's own
  // header comment), each row needs the rate that was actually in effect in
  // ITS OWN month, the same toUSDForMonth pattern computeDashboard.ts
  // already uses everywhere else, or a rate change since the transaction
  // was logged silently reprices history and disagrees with Overview/
  // Statistics for the exact same transaction.
  const toUSDOn = makeToUSDOn(data); // plan J (merged in session 23, bafa688): each ledger row at its own day's rate
  const BL = { NEEDS: t("Needs"), WANTS: t("Wants"), SAVINGS: t("Savings"), INCOME: t("Income"), TRANSFER: t("Transfer") } as const;

  // SEC-02: this page is same-origin HTML built by interpolation, and stored
  // data isn't trustworthy -- an imported file can put markup in any field,
  // including ones typed as dates or numbers. So every interpolated value that
  // isn't a literal goes through one of these. money() is the exception: it
  // can only ever produce "$", digits, separators or "NaN".
  const h = (v: unknown) => escapeHtml(v);
  const tag = (words: string) => ` <span class="tag">${h(words)}</span>`;
  // A stored date is YYYY-MM-DD. Anything else is shown as escaped text rather than reshaped.
  const day = (iso: unknown) => (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("/") : h(iso));
  // A rate is a number. A stored value that isn't one shows as "—", never as markup.
  const pct = (v: unknown) => (v !== "" && v !== null && Number.isFinite(Number(v)) ? h(percent(Number(v))) : "—");

  // TODO 152, PR B (M4): the line under a total naming what it leaves out (escaped: names are typed text).
  const notCounted = (names: string[]) => (names.length > 0 ? `<p class="sub">${escapeHtml(notCountedLine(names))}</p>` : "");

  const ledgerTx = options.detailed
    // Phase 2.6.3b: a soft-deleted transaction must not appear in the
    // exported ledger.
    ? activeTransactions(data.transactions)
        .filter((row) => (!options.dateFrom || row.date >= options.dateFrom) && (!options.dateTo || row.date <= options.dateTo))
        .sort((a, b) => b.date.localeCompare(a.date))
    : [];
  // The range's spent (Needs + Wants) and saved, apart, as the summary card above gives them (owner's pick, 18 Dec
  // 2026). The shared spending rule (lib/spending.ts): a change-back nets against Wants; income, transfers and
  // other reimbursements stay out.
  const ledgerBuckets = spentByBucket(ledgerTx, (row) => toUSDOn(row.amount, row.currency, row.date));
  // Home's month figures and lines, read from the one place both use.
  const glance = monthSummary(dash.month);
  const ledgerRows = ledgerTx.map((row) => `
    <tr>
      <td>${day(row.date)}</td>
      <td>${escapeHtml(row.description)}</td>
      <td>${h(BL[row.bucket] ?? row.bucket)}</td>
      <td>${row.category ? escapeHtml(categoryLabel(row.category, data.customCategories)) : "—"}</td>
      <td class="num">${money(isMissing(row.amount) ? null : toUSDOn(row.amount, row.currency, row.date))}</td>
    </tr>`).join("");
  const from = options.dateFrom?.split("-").reverse().join("/"), to = options.dateTo?.split("-").reverse().join("/");
  const rangeLabel = from && to ? t("{from} to {to}", { from, to }) : from ? t("{from} to today", { from }) : to ? t("the start to {to}", { to }) : t("all time");

  const goalRows = dash.goals.map((g) => `
    <tr>
      <td>${escapeHtml(g.emoji ?? "")} ${escapeHtml(g.name)}${g.paused ? tag(t("paused")) : ""}${g.achieved ? tag(t("achieved")) : ""}</td>
      <td class="num">${money(isMissing(g.currentAmount) ? null : toUSD(g.currentAmount, g.currency))}</td>
      <td class="num">${money(isMissing(g.targetAmount) ? null : toUSD(g.targetAmount, g.currency))}</td>
      <td class="num">${g.missing ? "—" : h(percent(g.projection.pctComplete))}</td>
      <td class="num">${h(g.projection.targetDateDisplay)}</td>
    </tr>`).join("");

  const aMonth = (n: number | null) => h(t("{amount}/mo", { amount: money(n) }));
  const debtRows = data.debts.map((d) => `
    <tr>
      <td>${escapeHtml(d.name)}${debtPayoff(d, data.transactions, data).paidOff ? tag(t("paid off")) : ""}</td>
      <td class="num">${money(debtBalanceMissing(d) ? null : toUSD(derivedDebtBalance(d, data.transactions, data), d.currency))}</td>
      <td class="num">${isMissing(d.apr) ? amountMissing() : pct(d.apr)}</td>
      <td class="num">${aMonth(isMissing(d.minPayment) ? null : toUSD(d.minPayment, d.currency))}</td>
    </tr>`).join("");

  // Nominal (payment-status-independent) cost -- a just-paid bill is still a
  // real recurring obligation and belongs in this durable record; suppressing
  // it here (matching monthlyEquivalent's actual-spend-only semantics) used
  // to make it vanish from the report entirely the moment it got logged paid.
  // TODO 152, PR B: a recurring payment whose amount is missing isn't in this table or its total; the line under it names it.
  const activeRecurring = (data.recurring ?? []).filter((r): r is StoredRecurring & { amount: number } => !isMissing(r.amount) && toUSD(nominalMonthlyEquivalent(r, data.transactions ?? [], data), r.currency) > 0);
  const recurringMonthlyTotal = activeRecurring.reduce((s, r) => s + toUSD(nominalMonthlyEquivalent(r, data.transactions ?? [], data), r.currency), 0);
  // The recurring engine takes calendar days: the report's day, on this device.
  const reportToday = todayCalendarDay();
  const recurringRows = activeRecurring.map((r) => {
    const target = nextConfirmTarget(r, data.transactions, data, reportToday);
    const overdue = (target?.overdueCount ?? 0) > 0;
    const paidThisCycle = target ? isCycleConfirmed(r, target.dueDate, data.transactions) : false;
    const state = overdue
      ? tag(`${t("overdue")}${target!.overdueCount > 1 ? ` ×${target!.overdueCount}` : ""}`)
      : paidThisCycle ? tag(t("paid")) : "";
    return `
    <tr>
      <td>${escapeHtml(r.emoji ?? "")} ${escapeHtml(r.name)}${state}</td>
      <td>${h(BL[r.bucket] ?? r.bucket)}</td>
      <td>${r.category ? escapeHtml(categoryLabel(r.category, data.customCategories)) : "—"}</td>
      <td>${h(FREQ_LABELS[r.frequency] ?? r.frequency)}</td>
      <td class="num">${money(toUSD(r.amount, r.currency))}</td>
    </tr>`;
  }).join("");

  return `<!DOCTYPE html>
<html${currentLanguage() === "en" ? "" : ` lang="${currentLanguage()}" dir="${directionOf(currentLanguage())}"`}>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}" />
<title>${h(t("ESSA Financial Report"))} — ${escapeHtml(userName)}</title>
<style>
  @page { margin: 24mm 18mm; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #1a2420; margin: 0; padding: 32px; font-size: 13px; }
  h1 { font-size: 24px; margin: 0 0 2px; }
  h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.08em; color: #5a6b64; margin: 28px 0 8px; border-bottom: 1px solid #d8ddda; padding-bottom: 4px; }
  .sub { color: #5a6b64; font-size: 12px; margin: 0 0 24px; }
  .grid { display: flex; gap: 16px; }
  .card { flex: 1; border: 1px solid #d8ddda; border-radius: 8px; padding: 12px 14px; }
  .card .label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: #5a6b64; }
  .card .value { font-size: 20px; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #e6e9e7; font-size: 12px; }
  th { color: #5a6b64; font-weight: normal; text-transform: uppercase; font-size: 10px; letter-spacing: 0.05em; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .footer { margin-top: 32px; font-size: 10px; color: #8a958f; }
  .tag { font-size: 9px; text-transform: uppercase; letter-spacing: 0.05em; color: #8a958f; border: 1px solid #d8ddda; border-radius: 3px; padding: 1px 4px; margin-left: 4px; }
  @media print { body { padding: 0; } }${directionOf(currentLanguage()) === "rtl" ? "\n  th, td { text-align: right; } td.num, th.num { text-align: left; } .tag { margin: 0 4px 0 0; }" : ""}
</style>
</head>
<body>
  <h1>${h(t("ESSA Financial Report"))}</h1>
  <p class="sub">${escapeHtml(userName)} · ${h(t("Generated {day}", { day: generatedAt }))}</p>

  <h2>${h(t("Financial health"))}</h2>
  <div class="grid">
    <div class="card"><div class="label">${h(t("Score"))}</div><div class="value">${dash.health.measured ? `${h(dash.health.score)} / 100 &middot; ${escapeHtml(dash.health.grade)}` : h(t("No score yet"))}</div></div>
    <div class="card"><div class="label">${h(t("Net worth"))}</div><div class="value">${money(dash.netWorth.total)}${dash.netWorth.tier ? ` &middot; ${escapeHtml(dash.netWorth.tier)}` : ""}</div></div>
  </div>${notCounted([...dash.notCounted.netWorth, ...dash.notCounted.netWorthEntries])}${dash.netWorthTrend.filter((p) => Array.isArray(p.leftOut) && p.leftOut.length > 0).map((p) => `<p class="sub">${escapeHtml(incompleteMonthLine(p.ym, p.leftOut!))}</p>`).join("")}

  <h2>${periodNoun(paydayToday(startDay)) === "month" ? h(t("This month")) : h(t("This cycle"))}${paydayToday(startDay) > 1 ? ` &middot; ${h(cycleLabelLong(reportPeriod, startDay))}` : ""}</h2>
  <div class="grid">
    <div class="card"><div class="label">${h(t("Income"))}</div><div class="value">${money(dash.month.income)}</div></div>
    <div class="card"><div class="label">${h(t("Spent"))}</div><div class="value">${money(glance.spent)}</div>${dash.month.income > 0 ? `<div class="label">${h(monthSpentLine(glance, money))}</div>` : ""}</div>
    <div class="card"><div class="label">${h(t("Saved"))}</div><div class="value">${money(glance.saved)} &middot; ${h(percent(Number(glance.savedPct), 1))}</div></div>
  </div>
  ${dash.month.income > 0 ? `<p class="sub">${h(monthLeftLine(glance, money))}</p>` : ""}${notCounted(dash.notCounted.month)}

  <h2>${h(t("Budget"))} &middot; ${escapeHtml(ruleLabel)}</h2>
  <table>
    <tr><th>${h(t("Bucket"))}</th><th class="num">${h(t("Target %"))}</th><th class="num">${h(t("Target $"))}</th><th class="num">${h(t("Spent"))}</th></tr>
    <tr><td>${h(BL.NEEDS)}</td><td class="num">${h(percent(dash.budgetTargetPct.needs))}</td><td class="num">${money(dash.budgetTargets.needs)}</td><td class="num">${money(dash.month.needsSpend)}</td></tr>
    <tr><td>${h(BL.WANTS)}</td><td class="num">${h(percent(dash.budgetTargetPct.wants))}</td><td class="num">${money(dash.budgetTargets.wants)}</td><td class="num">${money(dash.month.wantsSpend)}</td></tr>
    <tr><td>${h(BL.SAVINGS)}</td><td class="num">${h(percent(dash.budgetTargetPct.savings))}</td><td class="num">${money(dash.budgetTargets.savings)}</td><td class="num">${money(dash.month.savingsContrib)}</td></tr>
  </table>${notCounted(dash.notCounted.month)}

  <h2>${h(t("Safety net"))}</h2>
  <div class="grid">
    <div class="card"><div class="label">${h(t("Balance"))}</div><div class="value">${money(dash.emergencyFund.balance)} / ${money(dash.emergencyFund.targetAmount)}</div></div>
    <div class="card"><div class="label">${h(t("Funded"))}</div><div class="value">${h(percent(dash.emergencyFund.pctFunded))}</div></div>
    <div class="card"><div class="label">${h(t("Coverage"))}</div><div class="value">${h(t("{n} mo of needs", { n: dash.emergencyFund.coverageMonths }))}</div></div>
  </div>${notCounted(dash.notCounted.safetyNet)}

  ${data.debts.length > 0 ? `
  <h2>${h(t("Debts"))} &middot; ${h(t("{amount} owed", { amount: money(dash.debt.totalBalance) }))}${dash.debt.plan?.feasible && dash.debt.plan.debtFreeDateDisplay && dash.notCounted.debtPlan.length === 0 ? ` &middot; ${h(t("debt-free {date}", { date: dash.debt.plan.debtFreeDateDisplay }))}` : ""}</h2>
  <table>
    <tr><th>${h(t("Name"))}</th><th class="num">${h(t("Balance"))}</th><th class="num">${h(t("APR"))}</th><th class="num">${h(t("Min payment"))}</th></tr>
    ${debtRows}
  </table>${notCounted(dash.notCounted.debts)}` : ""}

  ${activeRecurring.length > 0 || dash.notCounted.recurring.length > 0 ? `
  <h2>${h(t("Recurring payments"))} &middot; ${aMonth(recurringMonthlyTotal)}</h2>
  ${activeRecurring.length > 0 ? `<table>
    <tr><th>${h(t("Name"))}</th><th>${h(t("Bucket"))}</th><th>${h(t("Category"))}</th><th>${h(t("Frequency"))}</th><th class="num">${h(t("Amount"))}</th></tr>
    ${recurringRows}
  </table>` : ""}${notCounted(dash.notCounted.recurring)}` : ""}

  ${dash.goals.length > 0 ? `
  <h2>${h(t("Goals"))}</h2>
  <table>
    <tr><th>${h(t("Goal"))}</th><th class="num">${h(t("Saved"))}</th><th class="num">${h(t("Target"))}</th><th class="num">${h(t("Progress"))}</th><th class="num">${h(t("By"))}</th></tr>
    ${goalRows}
  </table>${notCounted(dash.notCounted.goals)}` : ""}

  ${options.detailed ? `
  <h2>${h(t("Transaction ledger"))} &middot; ${escapeHtml(rangeLabel)} &middot; ${h(tn(ledgerTx.length, "{n} entry", "{n} entries"))} &middot; ${h(t("{amount} spent", { amount: money(ledgerBuckets.needs + ledgerBuckets.wants) }))} &middot; ${h(t("{amount} saved", { amount: money(ledgerBuckets.savings) }))}</h2>
  <table>
    <tr><th>${h(t("Date"))}</th><th>${h(t("Description"))}</th><th>${h(t("Bucket"))}</th><th>${h(t("Category"))}</th><th class="num">${h(t("Amount"))}</th></tr>
    ${ledgerRows || `<tr><td colspan="5" style="color:#8a958f;">${h(t("No transactions in this range."))}</td></tr>`}
  </table>` : ""}

  <p class="footer">${h(t("Generated locally in your browser by ESSA. This data never left your device to produce this report."))}</p>
</body>
</html>`;
}

function escapeHtml(v: unknown): string {
  // Accepts anything: a field typed as text can hold a number (or worse) from an imported file.
  return (v == null ? "" : String(v)).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}
