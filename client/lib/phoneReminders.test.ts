// App plan item 4 (owner, 2026-12-12, "Start building"): reminders on the phone, from the phone itself (local
// notifications; nothing goes through a server). Three kinds: a bill on its due day, payday, and the 14-day export
// reminder when backup is off (D3). Each at 9 AM local time. Names, never amounts: the lock screen shows them.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  planPhoneReminders, syncPhoneReminders, clearPhoneReminders, phoneRemindersOn, setPhoneRemindersOn,
  setReminderPluginForTests, REMINDER_TEXT, type ReminderPlugin,
} from "./phoneReminders";
import { DEFAULT_DATA, type LocalFinancials, type StoredRecurring } from "./localData";

const at9 = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9, 0, 0, 0);
const NOW = new Date(2026, 11, 12, 15, 0); // 12 Dec 2026, 3 PM local
const bill = (o: Partial<StoredRecurring>): StoredRecurring => ({
  id: "rent", name: "Rent", emoji: "", amount: 900, currency: "USD", frequency: "monthly", bucket: "NEEDS",
  startDate: "2026-01-20", endDate: null, totalAmount: null, createdAt: "2026-01-01T00:00:00.000Z", ...o,
} as StoredRecurring);
const data = (o: Partial<LocalFinancials> = {}): LocalFinancials => ({ ...DEFAULT_DATA, ...o } as LocalFinancials);
const plan = (o: Partial<Parameters<typeof planPhoneReminders>[0]> = {}) =>
  planPhoneReminders({ data: data(), now: NOW, backupOff: false, lastExportAt: null, clockAt: null, ...o });

describe("planning", () => {
  it("a bill: on its next due day at 9 AM, named, with no amount", () => {
    // Rent's January to November cycles are confirmed... here simply: one that starts on the 20th this month.
    const r = plan({ data: data({ recurring: [bill({ startDate: "2026-12-20" })] }) });
    expect(r).toHaveLength(1);
    expect(r[0].at).toEqual(at9(2026, 12, 20));
    expect(r[0].title).toBe("Rent is due today");
    expect(JSON.stringify(r)).not.toContain("900");
  });

  it("no bill reminder for one already overdue (the banner in the app asks about those), or past the horizon", () => {
    expect(plan({ data: data({ recurring: [bill({ startDate: "2026-12-01" })] }) })).toEqual([]);
    expect(plan({ data: data({ recurring: [bill({ startDate: "2027-03-01" })] }) })).toEqual([]);
  });

  it("a bill due today is still reminded when 9 AM hasn't passed, and not when it has", () => {
    const d = data({ recurring: [bill({ startDate: "2026-12-12" })] });
    expect(plan({ data: d, now: new Date(2026, 11, 12, 8, 0) })).toHaveLength(1);
    expect(plan({ data: d })).toEqual([]);
  });

  it("payday: the next period's first day, only when the person set a payday", () => {
    expect(plan({ data: data({ cycleStartDay: 25 }) })).toEqual([
      expect.objectContaining({ at: at9(2026, 12, 25), title: REMINDER_TEXT.paydayTitle }),
    ]);
    expect(plan({ data: data({ cycleStartDay: undefined }) })).toEqual([]);
  });

  it("export: 14 days after the later of the last download and the clock, only with backup off", () => {
    const o = { lastExportAt: "2026-12-01T10:00:00.000Z", clockAt: "2026-11-20T10:00:00.000Z" };
    const off = plan({ ...o, backupOff: true });
    expect(off).toHaveLength(1);
    expect(off[0].title).toBe(REMINDER_TEXT.exportTitle);
    const due = new Date(Date.parse("2026-12-15T10:00:00.000Z"));
    expect(off[0].at).toEqual(at9(due.getFullYear(), due.getMonth() + 1, due.getDate()));
    expect(plan({ ...o, backupOff: false })).toEqual([]);
    // Already due: the Overview says so; nothing to schedule.
    expect(plan({ lastExportAt: "2026-11-01T10:00:00.000Z", clockAt: null, backupOff: true })).toEqual([]);
  });

  it("gives each reminder its own id, sorted by time", () => {
    const r = plan({ data: data({ cycleStartDay: 25, recurring: [bill({ startDate: "2026-12-20" }), bill({ id: "net", name: "Internet", startDate: "2026-12-14" })] }) });
    expect(r.map((x) => x.title)).toEqual(["Internet is due today", "Rent is due today", REMINDER_TEXT.paydayTitle]);
    expect(new Set(r.map((x) => x.id)).size).toBe(3);
    expect(r.every((x) => Number.isInteger(x.id) && x.id > 0 && x.id < 2 ** 31)).toBe(true);
  });
});

function fakePlugin(display = "granted") {
  const pending = new Map<number, unknown>();
  const p: ReminderPlugin & { pending: Map<number, unknown> } = {
    pending,
    checkPermissions: vi.fn(async () => ({ display })),
    requestPermissions: vi.fn(async () => ({ display })),
    getPending: vi.fn(async () => ({ notifications: [...pending.keys()].map((id) => ({ id })) })),
    cancel: vi.fn(async ({ notifications }) => { for (const n of notifications) pending.delete(n.id); }),
    schedule: vi.fn(async ({ notifications }) => { for (const n of notifications) pending.set(n.id, n); return { notifications }; }),
  };
  return p;
}

describe("on the phone", () => {
  const saved = process.env.NEXT_PUBLIC_ESSA_TARGET;
  beforeEach(() => { localStorage.clear(); process.env.NEXT_PUBLIC_ESSA_TARGET = "app"; });
  afterEach(() => {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = saved;
    setReminderPluginForTests(null);
  });
  const list = [{ id: 7, at: at9(2026, 12, 20), title: "Rent is due today", body: REMINDER_TEXT.billBody }];

  it("off until the person turns it on, which asks the phone's permission", async () => {
    const p = fakePlugin();
    setReminderPluginForTests(p);
    expect(phoneRemindersOn("u1")).toBe(false);
    await syncPhoneReminders("u1", list);
    expect(p.schedule).not.toHaveBeenCalled();
    expect(await setPhoneRemindersOn("u1", true)).toBe(true);
    expect(p.requestPermissions).toHaveBeenCalled();
    expect(phoneRemindersOn("u1")).toBe(true);
  });

  it("a refused permission leaves it off", async () => {
    setReminderPluginForTests(fakePlugin("denied"));
    expect(await setPhoneRemindersOn("u1", true)).toBe(false);
    expect(phoneRemindersOn("u1")).toBe(false);
  });

  it("replaces what's scheduled with the new list, allowed while the phone sleeps", async () => {
    const p = fakePlugin();
    setReminderPluginForTests(p);
    await setPhoneRemindersOn("u1", true);
    p.pending.set(99, {});
    await syncPhoneReminders("u1", list);
    expect([...p.pending.keys()]).toEqual([7]);
    const n = (p.schedule as ReturnType<typeof vi.fn>).mock.calls[0][0].notifications[0];
    expect(n.schedule).toEqual({ at: list[0].at, allowWhileIdle: true });
  });

  it("schedules nothing if the phone's permission was taken away since", async () => {
    const p = fakePlugin();
    setReminderPluginForTests(p);
    await setPhoneRemindersOn("u1", true);
    p.checkPermissions = vi.fn(async () => ({ display: "denied" }));
    await syncPhoneReminders("u1", list);
    expect(p.schedule).not.toHaveBeenCalled();
  });

  it("turning it off, or clearing (sign out), removes every scheduled reminder", async () => {
    const p = fakePlugin();
    setReminderPluginForTests(p);
    await setPhoneRemindersOn("u1", true);
    await syncPhoneReminders("u1", list);
    await setPhoneRemindersOn("u1", false);
    expect(p.pending.size).toBe(0);
    await setPhoneRemindersOn("u1", true);
    await syncPhoneReminders("u1", list);
    await clearPhoneReminders();
    expect(p.pending.size).toBe(0);
  });

  it("does nothing on the website", async () => {
    delete process.env.NEXT_PUBLIC_ESSA_TARGET;
    const p = fakePlugin();
    setReminderPluginForTests(p);
    expect(await setPhoneRemindersOn("u1", true)).toBe(false);
    await syncPhoneReminders("u1", list);
    expect(p.requestPermissions).not.toHaveBeenCalled();
    expect(p.schedule).not.toHaveBeenCalled();
  });
});
