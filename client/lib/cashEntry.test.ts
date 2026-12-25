// Quick cash logging (owner, 23 Dec 2026; docs/plans/quick-cash.md): one ask for the cash entry, and the home-screen
// shortcut's address.
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { askLogCash, takeLogCashFromAddress, LOG_CASH_EVENT } from "./cashEntry";

afterEach(() => { window.history.replaceState(null, "", "/"); });

describe("asking for the cash entry", () => {
  it("askLogCash sends the page its event", () => {
    const heard = vi.fn();
    window.addEventListener(LOG_CASH_EVENT, heard);
    askLogCash();
    window.removeEventListener(LOG_CASH_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("the shortcut's address (?log=cash) asks once, and is taken off the address", () => {
    window.history.replaceState(null, "", "/?log=cash");
    expect(takeLogCashFromAddress()).toBe(true);
    expect(window.location.search).toBe("");
    expect(takeLogCashFromAddress()).toBe(false);
  });

  it("other queries stay, and another value doesn't ask", () => {
    window.history.replaceState(null, "", "/?log=card&x=1");
    expect(takeLogCashFromAddress()).toBe(false);
    expect(window.location.search).toBe("?log=card&x=1");
    window.history.replaceState(null, "", "/?x=1&log=cash");
    expect(takeLogCashFromAddress()).toBe(true);
    expect(window.location.search).toBe("?x=1");
  });

  it("the installed app's home-screen shortcut is \"Log cash\", opening /?log=cash", () => {
    const m = JSON.parse(readFileSync(join(__dirname, "..", "public", "manifest.webmanifest"), "utf8"));
    expect(m.shortcuts).toEqual([expect.objectContaining({ name: "Log cash", url: "/?log=cash" })]);
  });

  it("the page opens My Finances' cash entry on each ask, and Home has the button", () => {
    const page = readFileSync(join(__dirname, "..", "app", "page.tsx"), "utf8");
    expect(page).toMatch(/if \(takeLogCashFromAddress\(\)\) open\(\);/);
    expect(page).toMatch(/window\.addEventListener\(LOG_CASH_EVENT, open\);/);
    expect(page).toMatch(/cashEntrySignal=\{cashEntrySignal\} onCashEntryOpened=/);
    const home = readFileSync(join(__dirname, "..", "components", "FinancialDashboard.tsx"), "utf8");
    expect(home).toMatch(/onClick=\{askLogCash\}/);
  });
});
