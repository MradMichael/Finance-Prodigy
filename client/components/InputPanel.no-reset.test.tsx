// "Reset all data" no longer lives on My Finances -- it moved to Profile's
// Danger zone, next to Delete account. A destructive control in a footer
// beside "Saved in your browser" was one misclick-and-type from wiping the
// account, and its confirm understated what it did.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import InputPanel from "./InputPanel";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials } from "../lib/localData";
import type { BackupState } from "../lib/backupLabel";

afterEach(cleanup);

function renderPanel(over: Partial<LocalFinancials> = {}, backup?: BackupState) {
  const data = { ...DEFAULT_DATA, income: 3000, ...over } as LocalFinancials;
  render(<InputPanel financials={data} dashData={computeDashboard(data)} onChange={vi.fn()} onEdit={vi.fn()} onPay={vi.fn()} backup={backup} />);
}

describe("My Finances has no reset", () => {
  it("the button is gone", () => {
    renderPanel();
    // Premise: the panel rendered, so an absent button is not an absent panel.
    expect(screen.getByRole("button", { name: /Manage/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /reset all data/i })).toBeNull();
  });

  it("the footer says where data lives, accurately for each backup state", () => {
    renderPanel();
    expect(document.body.textContent).toMatch(/Saved in your browser/);
    expect(document.body.textContent).not.toMatch(/backed up/i);
    const on = { syncChoice: { enabled: true, decidedAt: "2026-09-28T10:00:00.000Z" } };
    const says = (backup?: BackupState) => { cleanup(); renderPanel(on, backup); return screen.getByText(/^Saved in your browser/).textContent; };
    expect(says("done")).toBe("Saved in your browser · backed up to ESSA's server");
    expect(says("waiting")).toBe("Saved in your browser · not backed up yet");
    expect(says("stopped")).toBe("Saved in your browser · backup has stopped on this device");
    expect(says("checking")).toBe("Saved in your browser");
    expect(says()).toBe("Saved in your browser"); // on isn't the same as backed up
  });
});
