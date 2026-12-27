// D3: "Download my data" now has two buttons, Profile's and the Overview's export reminder. Both go through one
// function, which writes the same file Profile always wrote (deleted transactions left out) and records the
// time on this device for the reminder.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { downloadDataFile, setShareForTests } from "./exportData";
import { deleteItem } from "./recentlyDeleted";
import { DEFAULT_DATA, exportFileName, type LocalFinancials, type StoredTransaction } from "./localData";

let blobs: Blob[];
let names: string[];
beforeEach(() => {
  localStorage.clear();
  blobs = []; names = [];
  Object.assign(URL, { createObjectURL: vi.fn((b: Blob) => { blobs.push(b); return "blob:essa"; }), revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T09:00:00.000Z"));
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const live = { id: "t1", amount: 5, currency: "USD", bucket: "WANTS", description: "Coffee", date: "2026-11-19" } as StoredTransaction;
const gone = { ...live, id: "t2", description: "Deleted one", deletedAt: "2026-11-19T10:00:00.000Z" } as StoredTransaction;

describe("downloadDataFile", () => {
  it("writes Profile's file: the data, without deleted transactions, under the export file name", async () => {
    downloadDataFile({ ...DEFAULT_DATA, income: 3000, transactions: [live, gone] } as LocalFinancials, "u1");
    expect(blobs).toHaveLength(1);
    const written = JSON.parse(await blobs[0].text());
    expect(written.income).toBe(3000);
    expect(written.transactions.map((t: StoredTransaction) => t.id)).toEqual(["t1"]);
    expect(names).toEqual([exportFileName(new Date())]);
  });

  it("leaves out the goals, debts and bills kept 30 days after they're deleted", async () => {
    const goal = { id: "g1", name: "Laptop", emoji: "💻", targetAmount: 1200, currentAmount: 0, openingAmount: 0, currency: "USD", targetDate: "2027-06-01" } as unknown as LocalFinancials["goals"][number];
    downloadDataFile(deleteItem({ ...DEFAULT_DATA, goals: [goal] } as LocalFinancials, "goals", "g1"), "u1");
    const written = await blobs[0].text();
    expect(written).not.toContain("Laptop");
    expect(JSON.parse(written)).not.toHaveProperty("recentlyDeleted");
  });

  it("records the time on this device, for this account only", () => {
    downloadDataFile({ ...DEFAULT_DATA } as LocalFinancials, "u1");
    expect(localStorage.getItem("essa_last_export_u1")).toBe("2026-11-20T09:00:00.000Z");
    expect(localStorage.getItem("essa_last_export_u2")).toBeNull();
  });
});

// App plan item 6: in the phone app the same file goes to the share sheet (lib/phoneShare.ts); the web view has no
// downloads.
describe("downloadDataFile in the phone app", () => {
  const savedTarget = process.env.NEXT_PUBLIC_ESSA_TARGET;
  let shared: { name: string; text?: string; title: string }[];
  let answer: "shared" | "cancelled" | "failed";
  beforeEach(() => {
    process.env.NEXT_PUBLIC_ESSA_TARGET = "app"; shared = []; answer = "shared";
    setShareForTests(async (f) => { shared.push(f); return answer; });
  });
  afterEach(() => {
    setShareForTests(null);
    if (savedTarget === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = savedTarget;
  });

  it("hands the same file, under the same name, to the share sheet, and downloads nothing", async () => {
    expect(await downloadDataFile({ ...DEFAULT_DATA, income: 3000, transactions: [live, gone] } as LocalFinancials, "u1")).toBe("shared");
    expect(blobs).toHaveLength(0);
    expect(names).toEqual([]);
    expect(shared).toHaveLength(1);
    expect(shared[0].name).toBe(exportFileName(new Date()));
    const written = JSON.parse(shared[0].text ?? "");
    expect(written.income).toBe(3000);
    expect(written.transactions.map((t: StoredTransaction) => t.id)).toEqual(["t1"]);
  });

  it("records the time for the export reminder only once the file was shared", async () => {
    answer = "cancelled";
    expect(await downloadDataFile({ ...DEFAULT_DATA } as LocalFinancials, "u1")).toBe("cancelled");
    expect(localStorage.getItem("essa_last_export_u1")).toBeNull();
    answer = "failed";
    expect(await downloadDataFile({ ...DEFAULT_DATA } as LocalFinancials, "u1")).toBe("failed");
    expect(localStorage.getItem("essa_last_export_u1")).toBeNull();
    answer = "shared";
    await downloadDataFile({ ...DEFAULT_DATA } as LocalFinancials, "u1");
    expect(localStorage.getItem("essa_last_export_u1")).toBe("2026-11-20T09:00:00.000Z");
  });
});
