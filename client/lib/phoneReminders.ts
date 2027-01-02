// App plan item 4 (owner, 2026-12-12, "Start building"): reminders on the phone. The phone schedules them itself
// (Capacitor local notifications); nothing goes through a server, and they fire with ESSA closed. Off until the
// person turns them on in Profile, which asks Android's permission. Three kinds, each at 9 AM local time:
// - a bill on its next due day (none for one already overdue: the in-app banner, DueReminder, asks about those);
// - payday, the next period's first day, when the person has set a payday;
// - the export reminder (D3), 14 days after the later of the last download and its clock, with backup off.
// Names, never amounts: a notification shows on the lock screen. The list covers the next HORIZON_DAYS and is
// rebuilt whenever Home has the data, so a reminder for the following cycle is set the next time ESSA is opened.
// Quick cash logging (owner, 23 Dec 2026; docs/plans/quick-cash.md): a fourth kind, its own switch, off by default:
// at 8 PM each of the next CASH_NUDGE_DAYS evenings, "Spent any cash today?", left out today once a cash entry is
// logged today. Tapping it opens the cash entry (LOG_CASH_EVENT).
import { isAppBuild } from "./appTarget";
import { calendarDayOf } from "./calendarDay";
import { nextConfirmTarget, type LocalFinancials } from "./localData";
import { cycleBounds, currentCycleKey } from "./period";
import { EXPORT_REMINDER_DAYS } from "./exportReminder";
import { askLogCash } from "./cashEntry";
import { t } from "./words";

export const HORIZON_DAYS = 35;
export const CASH_NUDGE_DAYS = 7;
export const CASH_NUDGE_HOUR = 20;
/** What the evening nudge's tap asks for (the notification's extra). */
export const OPEN_LOG_CASH = "log-cash";
const MAX_REMINDERS = 40;
const HOUR = 9;
const DAY_MS = 86_400_000;

export const REMINDER_TEXT = {
  billTitle: (name: string) => t("{name} is due today", { name }),
  get billBody() { return t("Open ESSA to mark it paid."); },
  get paydayTitle() { return t("Payday"); },
  get paydayBody() { return t("A new period starts in ESSA today."); },
  get exportTitle() { return t("Download a copy of your ESSA data"); },
  get exportBody() { return t("Backup is off, so this phone holds the only copy. Profile has Download my data."); },
  get cashTitle() { return t("Spent any cash today?"); },
  get cashBody() { return t("Tap to log it in ESSA."); },
};

export interface PhoneReminder { id: number; at: Date; title: string; body: string; extra?: { open: string } }

/** 9 AM local time on a calendar day written YYYY-MM-DD. */
function nineOn(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d, HOUR, 0, 0, 0);
}
function localYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** What should be scheduled now: future reminders within the horizon, earliest first. */
export function planPhoneReminders(o: {
  data: LocalFinancials; now: Date; backupOff: boolean; lastExportAt: string | null; clockAt: string | null; cashNudge?: boolean;
}): PhoneReminder[] {
  const until = o.now.getTime() + HORIZON_DAYS * DAY_MS;
  const out: Omit<PhoneReminder, "id">[] = [];
  const add = (at: Date, title: string, body: string, extra?: { open: string }) => {
    if (at.getTime() > o.now.getTime() && at.getTime() <= until) out.push({ at, title, body, ...(extra ? { extra } : {}) });
  };

  const today = calendarDayOf(o.now);
  for (const r of o.data.recurring ?? []) {
    const target = nextConfirmTarget(r, o.data.transactions ?? [], o.data, today);
    if (!target) continue; // an overdue one has a past due day, which add() leaves out
    add(nineOn(target.dueDate.toISOString().slice(0, 10)), REMINDER_TEXT.billTitle(r.name), REMINDER_TEXT.billBody);
  }

  const payday = o.data.cycleStartDay;
  if (typeof payday === "number" && payday >= 1 && payday <= 31) {
    const { end } = cycleBounds(currentCycleKey(o.now, payday), payday); // the next period's first local midnight
    add(nineOn(localYmd(end)), REMINDER_TEXT.paydayTitle, REMINDER_TEXT.paydayBody);
  }

  if (o.backupOff) {
    const since = [o.lastExportAt, o.clockAt].filter((t): t is string => !!t && !Number.isNaN(Date.parse(t))).map(Date.parse);
    if (since.length) add(nineOn(localYmd(new Date(Math.max(...since) + EXPORT_REMINDER_DAYS * DAY_MS))), REMINDER_TEXT.exportTitle, REMINDER_TEXT.exportBody);
  }

  if (o.cashNudge) {
    const todayYmd = localYmd(o.now);
    const cashToday = (o.data.transactions ?? []).some((t) => t.deletedAt == null && t.paymentMethod === "cash" && t.date === todayYmd);
    for (let i = cashToday ? 1 : 0; i < CASH_NUDGE_DAYS + (cashToday ? 1 : 0); i++) {
      const at = new Date(o.now.getFullYear(), o.now.getMonth(), o.now.getDate() + i, CASH_NUDGE_HOUR, 0, 0, 0);
      add(at, REMINDER_TEXT.cashTitle, REMINDER_TEXT.cashBody, { open: OPEN_LOG_CASH });
    }
  }

  return out
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, MAX_REMINDERS)
    .map((r, i) => ({ ...r, id: 1001 + i }));
}

/** The part of @capacitor/local-notifications (v9) this uses. */
export interface ReminderPlugin {
  checkPermissions(): Promise<{ display: string }>;
  requestPermissions(): Promise<{ display: string }>;
  getPending(): Promise<{ notifications: { id: number }[] }>;
  cancel(o: { notifications: { id: number }[] }): Promise<void>;
  schedule(o: { notifications: { id: number; title: string; body: string; schedule: { at: Date; allowWhileIdle: boolean }; extra?: { open: string } }[] }): Promise<unknown>;
  /** A tap on a notification (quick cash logging). */
  addListener?(event: "localNotificationActionPerformed", fn: (a: { notification: { extra?: { open?: string } | null } }) => void): Promise<{ remove: () => Promise<void> }>;
}

let override: ReminderPlugin | null = null;
export function setReminderPluginForTests(p: ReminderPlugin | null): void { override = p; }
async function plugin(): Promise<ReminderPlugin> {
  if (override) return override;
  // A plain object that calls through, never the plugin itself as a promise's value (lib/capacitorPlugins.test.ts).
  const ln = (await import("@capacitor/local-notifications")).LocalNotifications as unknown as ReminderPlugin;
  return {
    checkPermissions: () => ln.checkPermissions(),
    requestPermissions: () => ln.requestPermissions(),
    getPending: () => ln.getPending(),
    cancel: (o) => ln.cancel(o),
    schedule: (o) => ln.schedule(o),
    addListener: (event, fn) => ln.addListener!(event, fn),
  };
}

const ON = (userId: string) => `essa_phone_reminders_${userId}`;

export function phoneRemindersOn(userId: string): boolean {
  if (!isAppBuild()) return false;
  try { return localStorage.getItem(ON(userId)) === "1"; } catch { return false; }
}

/** Profile's switch. Turning on asks the phone's permission; true when reminders are now on. */
export async function setPhoneRemindersOn(userId: string, on: boolean): Promise<boolean> {
  if (!isAppBuild()) return false;
  if (!on) {
    try { localStorage.removeItem(ON(userId)); } catch { /* storage unavailable */ }
    await clearPhoneReminders();
    return false;
  }
  try {
    if ((await (await plugin()).requestPermissions()).display !== "granted") return false;
  } catch { return false; }
  try { localStorage.setItem(ON(userId), "1"); } catch { return false; }
  return true;
}

/** Replaces every scheduled ESSA reminder with `list`, when reminders are on and the phone still allows them. */
export async function syncPhoneReminders(userId: string, list: PhoneReminder[]): Promise<void> {
  if (!phoneRemindersOn(userId)) return;
  try {
    const p = await plugin();
    if ((await p.checkPermissions()).display !== "granted") return;
    await clearPhoneReminders();
    if (list.length) {
      await p.schedule({ notifications: list.map((r) => ({ id: r.id, title: r.title, body: r.body, schedule: { at: r.at, allowWhileIdle: true }, ...(r.extra ? { extra: r.extra } : {}) })) });
    }
  } catch { /* a reminder: the in-app ones still show */ }
}

/** Removes every scheduled reminder (Sign out, Delete account, the switch turned off). */
export async function clearPhoneReminders(): Promise<void> {
  if (!isAppBuild() && !override) return;
  try {
    const p = await plugin();
    const { notifications } = await p.getPending();
    if (notifications.length) await p.cancel({ notifications: notifications.map((n) => ({ id: n.id })) });
  } catch { /* nothing scheduled, or no plugin */ }
}

const NUDGE = (userId: string) => `essa_cash_nudge_${userId}`;

/** The evening nudge's own switch (quick cash logging): off unless turned on, and only with reminders on. */
export function cashNudgeOn(userId: string): boolean {
  if (!phoneRemindersOn(userId)) return false;
  try { return localStorage.getItem(NUDGE(userId)) === "1"; } catch { return false; }
}

export function setCashNudgeOn(userId: string, on: boolean): boolean {
  try {
    if (on) localStorage.setItem(NUDGE(userId), "1");
    else localStorage.removeItem(NUDGE(userId));
  } catch { return false; }
  return on;
}

/** A tap on the evening nudge opens the cash entry. Returns a function that stops listening. */
export async function listenForCashNudgeTaps(): Promise<() => void> {
  if (!isAppBuild() && !override) return () => {};
  try {
    const p = await plugin();
    if (!p.addListener) return () => {};
    const h = await p.addListener("localNotificationActionPerformed", (a) => {
      if (a?.notification?.extra?.open === OPEN_LOG_CASH) askLogCash();
    });
    return () => { void h.remove(); };
  } catch {
    return () => {};
  }
}
