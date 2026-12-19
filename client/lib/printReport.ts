import { spentByBucket } from "./spending";
import type { LocalFinancials, StoredRecurring } from "./localData";
import { paydayOf, BUDGET_RULES, nominalMonthlyEquivalent, nextConfirmTarget, isCycleConfirmed, categoryLabel, derivedDebtBalance, debtPayoff, activeTransactions, makeToUSDOn, makeToUSDLive } from "./localData";
import { paydayToday, currentCycleKey, cycleLabelLong, periodNoun, dayLabel } from "./period";
import { monthSummary, monthSpentLine, monthLeftLine, type computeDashboard } from "./computeDashboard";
import { todayCalendarDay } from "./calendarDay";
import { AMOUNT_MISSING, isMissing } from "./amount";
import { notCountedLine, debtBalanceMissing, incompleteMonthLine } from "./missing";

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
  const money = (n: number | null) => isMissing(n) ? AMOUNT_MISSING : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Math.round(n));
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
  const BL = { NEEDS: "Needs", WANTS: "Wants", SAVINGS: "Savings", INCOME: "Income", TRANSFER: "Transfer" } as const;

  // SEC-02: this page is same-origin HTML built by interpolation, and stored
  // data isn't trustworthy -- an imported file can put markup in any field,
  // including ones typed as dates or numbers. So every interpolated value that
  // isn't a literal goes through one of these. money() is the exception: it
  // can only ever produce "$", digits, separators or "NaN".
  const h = (v: unknown) => escapeHtml(v);
  // A stored date is YYYY-MM-DD. Anything else is shown as escaped text rather than reshaped.
  const day = (iso: unknown) => (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("/") : h(iso));
  // A rate is a number. A stored value that isn't one shows as "—", never as markup.
  const pct = (v: unknown) => (v !== "" && v !== null && Number.isFinite(Number(v)) ? `${Number(v)}%` : "—");

  // TODO 152, PR B (M4): the line under a total naming what it leaves out (escaped: names are typed text).
  const notCounted = (names: string[]) => (names.length > 0 ? `<p class="sub">${escapeHtml(notCountedLine(names))}</p>` : "");

  const ledgerTx = options.detailed
    // Phase 2.6.3b: a soft-deleted transaction must not appear in the
    // exported ledger.
    ? activeTransactions(data.transactions)
        .filter((t) => (!options.dateFrom || t.date >= options.dateFrom) && (!options.dateTo || t.date <= options.dateTo))
        .sort((a, b) => b.date.localeCompare(a.date))
    : [];
  // The range's spent (Needs + Wants) and saved, apart, as the summary card above gives them (owner's pick, 18 Dec
  // 2026). The shared spending rule (lib/spending.ts): a change-back nets against Wants; income, transfers and
  // other reimbursements stay out.
  const ledgerBuckets = spentByBucket(ledgerTx, (t) => toUSDOn(t.amount, t.currency, t.date));
  // Home's month figures and lines, read from the one place both use.
  const glance = monthSummary(dash.month);
  const ledgerRows = ledgerTx.map((t) => `
    <tr>
      <td>${day(t.date)}</td>
      <td>${escapeHtml(t.description)}</td>
      <td>${h(BL[t.bucket] ?? t.bucket)}</td>
      <td>${t.category ? escapeHtml(categoryLabel(t.category, data.customCategories)) : "—"}</td>
      <td class="num">${money(isMissing(t.amount) ? null : toUSDOn(t.amount, t.currency, t.date))}</td>
    </tr>`).join("");
  const rangeLabel = options.dateFrom || options.dateTo
    ? `${options.dateFrom ? options.dateFrom.split("-").reverse().join("/") : "the start"} to ${options.dateTo ? options.dateTo.split("-").reverse().join("/") : "today"}`
    : "all time";

  const goalRows = dash.goals.map((g) => `
    <tr>
      <td>${escapeHtml(g.emoji ?? "")} ${escapeHtml(g.name)}${g.paused ? ' <span class="tag">paused</span>' : ""}${g.achieved ? ' <span class="tag">achieved</span>' : ""}</td>
      <td class="num">${money(isMissing(g.currentAmount) ? null : toUSD(g.currentAmount, g.currency))}</td>
      <td class="num">${money(isMissing(g.targetAmount) ? null : toUSD(g.targetAmount, g.currency))}</td>
      <td class="num">${g.missing ? "—" : `${h(g.projection.pctComplete)}%`}</td>
      <td class="num">${h(g.projection.targetDateDisplay)}</td>
    </tr>`).join("");

  const debtRows = data.debts.map((d) => `
    <tr>
      <td>${escapeHtml(d.name)}${debtPayoff(d, data.transactions, data).paidOff ? ' <span class="tag">paid off</span>' : ""}</td>
      <td class="num">${money(debtBalanceMissing(d) ? null : toUSD(derivedDebtBalance(d, data.transactions, data), d.currency))}</td>
      <td class="num">${isMissing(d.apr) ? AMOUNT_MISSING : pct(d.apr)}</td>
      <td class="num">${money(isMissing(d.minPayment) ? null : toUSD(d.minPayment, d.currency))}/mo</td>
    </tr>`).join("");

  const FREQ_LABEL = { weekly: "Weekly", biweekly: "Every 2 weeks", monthly: "Monthly", every2months: "Every 2 months", quarterly: "Quarterly", biannually: "Every 6 months", yearly: "Yearly" } as const;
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
    const tag = overdue
      ? ` <span class="tag">overdue${target!.overdueCount > 1 ? ` ×${target!.overdueCount}` : ""}</span>`
      : paidThisCycle ? ' <span class="tag">paid</span>' : "";
    return `
    <tr>
      <td>${escapeHtml(r.emoji ?? "")} ${escapeHtml(r.name)}${tag}</td>
      <td>${h(BL[r.bucket] ?? r.bucket)}</td>
      <td>${r.category ? escapeHtml(categoryLabel(r.category, data.customCategories)) : "—"}</td>
      <td>${h(FREQ_LABEL[r.frequency] ?? r.frequency)}</td>
      <td class="num">${money(toUSD(r.amount, r.currency))}</td>
    </tr>`;
  }).join("");

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}" />
<title>ESSA Financial Report — ${escapeHtml(userName)}</title>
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
  @media print { body { padding: 0; } }
</style>
</head>
<body>
  <h1>ESSA Financial Report</h1>
  <p class="sub">${escapeHtml(userName)} · Generated ${h(generatedAt)}</p>

  <h2>Financial health</h2>
  <div class="grid">
    <div class="card"><div class="label">Score</div><div class="value">${dash.health.measured ? `${h(dash.health.score)} / 100 &middot; ${escapeHtml(dash.health.grade)}` : "No score yet"}</div></div>
    <div class="card"><div class="label">Net worth</div><div class="value">${money(dash.netWorth.total)}${dash.netWorth.tier ? ` &middot; ${escapeHtml(dash.netWorth.tier)}` : ""}</div></div>
  </div>${notCounted([...dash.notCounted.netWorth, ...dash.notCounted.netWorthEntries])}${dash.netWorthTrend.filter((p) => Array.isArray(p.leftOut) && p.leftOut.length > 0).map((p) => `<p class="sub">${escapeHtml(incompleteMonthLine(p.ym, p.leftOut!))}</p>`).join("")}

  <h2>This ${h(periodNoun(paydayToday(startDay)))}${paydayToday(startDay) > 1 ? ` &middot; ${h(cycleLabelLong(reportPeriod, startDay))}` : ""}</h2>
  <div class="grid">
    <div class="card"><div class="label">Income</div><div class="value">${money(dash.month.income)}</div></div>
    <div class="card"><div class="label">Spent</div><div class="value">${money(glance.spent)}</div>${dash.month.income > 0 ? `<div class="label">${h(monthSpentLine(glance, money))}</div>` : ""}</div>
    <div class="card"><div class="label">Saved</div><div class="value">${money(glance.saved)} &middot; ${h(Number(glance.savedPct).toFixed(1))}%</div></div>
  </div>
  ${dash.month.income > 0 ? `<p class="sub">${h(monthLeftLine(glance, money))}</p>` : ""}${notCounted(dash.notCounted.month)}

  <h2>Budget &middot; ${escapeHtml(ruleLabel)}</h2>
  <table>
    <tr><th>Bucket</th><th class="num">Target %</th><th class="num">Target $</th><th class="num">Spent</th></tr>
    <tr><td>Needs</td><td class="num">${h(dash.budgetTargetPct.needs)}%</td><td class="num">${money(dash.budgetTargets.needs)}</td><td class="num">${money(dash.month.needsSpend)}</td></tr>
    <tr><td>Wants</td><td class="num">${h(dash.budgetTargetPct.wants)}%</td><td class="num">${money(dash.budgetTargets.wants)}</td><td class="num">${money(dash.month.wantsSpend)}</td></tr>
    <tr><td>Savings</td><td class="num">${h(dash.budgetTargetPct.savings)}%</td><td class="num">${money(dash.budgetTargets.savings)}</td><td class="num">${money(dash.month.savingsContrib)}</td></tr>
  </table>${notCounted(dash.notCounted.month)}

  <h2>Safety net</h2>
  <div class="grid">
    <div class="card"><div class="label">Balance</div><div class="value">${money(dash.emergencyFund.balance)} / ${money(dash.emergencyFund.targetAmount)}</div></div>
    <div class="card"><div class="label">Funded</div><div class="value">${h(dash.emergencyFund.pctFunded)}%</div></div>
    <div class="card"><div class="label">Coverage</div><div class="value">${h(dash.emergencyFund.coverageMonths)} mo of needs</div></div>
  </div>${notCounted(dash.notCounted.safetyNet)}

  ${data.debts.length > 0 ? `
  <h2>Debts &middot; ${money(dash.debt.totalBalance)} owed${dash.debt.plan?.feasible && dash.debt.plan.debtFreeDateDisplay && dash.notCounted.debtPlan.length === 0 ? ` &middot; debt-free ${h(dash.debt.plan.debtFreeDateDisplay)}` : ""}</h2>
  <table>
    <tr><th>Name</th><th class="num">Balance</th><th class="num">APR</th><th class="num">Min payment</th></tr>
    ${debtRows}
  </table>${notCounted(dash.notCounted.debts)}` : ""}

  ${activeRecurring.length > 0 || dash.notCounted.recurring.length > 0 ? `
  <h2>Recurring payments &middot; ${money(recurringMonthlyTotal)}/mo</h2>
  ${activeRecurring.length > 0 ? `<table>
    <tr><th>Name</th><th>Bucket</th><th>Category</th><th>Frequency</th><th class="num">Amount</th></tr>
    ${recurringRows}
  </table>` : ""}${notCounted(dash.notCounted.recurring)}` : ""}

  ${dash.goals.length > 0 ? `
  <h2>Goals</h2>
  <table>
    <tr><th>Goal</th><th class="num">Saved</th><th class="num">Target</th><th class="num">Progress</th><th class="num">By</th></tr>
    ${goalRows}
  </table>${notCounted(dash.notCounted.goals)}` : ""}

  ${options.detailed ? `
  <h2>Transaction ledger &middot; ${escapeHtml(rangeLabel)} &middot; ${ledgerTx.length} entries &middot; ${money(ledgerBuckets.needs + ledgerBuckets.wants)} spent &middot; ${money(ledgerBuckets.savings)} saved</h2>
  <table>
    <tr><th>Date</th><th>Description</th><th>Bucket</th><th>Category</th><th class="num">Amount</th></tr>
    ${ledgerRows || `<tr><td colspan="5" style="color:#8a958f;">No transactions in this range.</td></tr>`}
  </table>` : ""}

  <p class="footer">Generated locally in your browser by ESSA. This data never left your device to produce this report.</p>
</body>
</html>`;
}

function escapeHtml(v: unknown): string {
  // Accepts anything: a field typed as text can hold a number (or worse) from an imported file.
  return (v == null ? "" : String(v)).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}
