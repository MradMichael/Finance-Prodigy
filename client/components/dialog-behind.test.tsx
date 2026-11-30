// TODO 144 (AUDIT 2.4.191): while a dialog is open, everything behind it is blocked (inert), and what an
// announcement behind it says is said by a line at the page root, once, with the same urgency.
// jsdom doesn't apply `inert`: these check the attribute and the line. The browser's part is in the live check.
import { it, expect, describe, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { useRef, useState, type ReactNode } from "react";
import { useDialogFocus } from "./useDialogFocus";
import EditTransactionSheet from "./EditTransactionSheet";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../lib/localData";

// Every time one of the root lines is given something to say: "polite: text".
let said: string[] = [];
let ear: MutationObserver;
const hear = (records: MutationRecord[]) => {
  for (const r of records) {
    const line = (r.target as Element).closest?.("[data-dialog-says]");
    const text = line ? Array.from(r.addedNodes).map((n) => n.textContent).join(" | ") : "";
    if (line && text) said.push(`${line.getAttribute("aria-live")}: ${text}`);
  }
};
beforeEach(() => {
  vi.useFakeTimers(); // the lines stay a second after the last close
  said = [];
  ear = new MutationObserver(hear);
  ear.observe(document.body, { subtree: true, childList: true });
});
afterEach(() => {
  cleanup();
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  ear.disconnect();
  document.body.innerHTML = "";
});
const settle = () => act(async () => { await Promise.resolve(); });
const lines = () => document.querySelectorAll("[data-dialog-says]").length;

function Box({ name, open = true, children }: { name: string; open?: boolean; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, open);
  return (
    <div className="fixed" data-testid={`overlay-${name}`}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={name}><button>In {name}</button></div>
      {children}
    </div>
  );
}

type Props = {
  first?: boolean; second?: boolean; nested?: boolean;
  status?: string; alert?: string; live?: string; off?: string; inBox?: string; late?: string; lateAlert?: string; outer?: string; inner?: string;
};
/** A page with regions of every kind, and up to three dialogs: two beside each other, one inside the first's overlay. */
function Page({ first, second, nested, status = "", alert = "", live = "", off = "", inBox = "", late = "", lateAlert = "", outer = "", inner = "" }: Props) {
  return (
    <div data-testid="root">
      <main>
        <button>Opener</button>
        <span role="status" data-testid="status">{status}</span>
        {alert && <div role="alert" data-testid="alert"><span>{alert}</span> <button>Try again</button></div>}
        <div role="status" aria-live="assertive" data-testid="live">{live}</div>
        <div aria-live="off" data-testid="off">{off}</div>
        <div role="status">{outer}<div role="status">{inner}</div></div>
      </main>
      <div data-testid="taken" ref={(el) => el?.setAttribute("inert", "")}>Already inert</div>
      {late && <p role="status" data-testid="late">{late}</p>}
      {lateAlert && <div role="alert" data-testid="late-alert">{lateAlert}<button>Reload</button></div>}
      {first && <Box name="First">{inBox && <p role="status">{inBox}</p>}{nested && <Box name="Nested" />}</Box>}
      {second && <Box name="Second" />}
    </div>
  );
}
const inert = (el: Element) => el.hasAttribute("inert");
const dialog = (name: string) => screen.getByRole("dialog", { name, hidden: true });
const main = () => document.querySelector("main")!;

describe("what is behind a dialog is blocked", () => {
  it("blocks what is behind, not the dialog, and lifts it when the dialog closes", () => {
    const view = render(<Page />);
    expect(inert(main())).toBe(false);
    view.rerender(<Page first />);
    expect(inert(main())).toBe(true);
    expect(dialog("First").closest("[inert]")).toBeNull();
    view.rerender(<Page />);
    expect(inert(main())).toBe(false);
  });

  it("leaves alone what was already inert, before and after", () => {
    const view = render(<Page first />);
    expect(inert(screen.getByTestId("taken"))).toBe(true);
    view.rerender(<Page />);
    expect(inert(screen.getByTestId("taken"))).toBe(true);
  });

  it("blocks the rest of the body too, and not scripts, styles or the router's announcer", () => {
    const other = document.createElement("div");
    const router = document.createElement("next-route-announcer");
    document.body.append(other, router, document.createElement("script"), document.createElement("style"));
    render(<Page first />);
    expect(inert(other)).toBe(true);
    expect(inert(router)).toBe(false);
    expect(document.querySelector("script[inert], style[inert]")).toBeNull();
  });

  it("a dialog inside another one's overlay blocks the first, until it closes", () => {
    const view = render(<Page first />);
    view.rerender(<Page first nested />);
    expect(inert(dialog("First"))).toBe(true);
    expect(dialog("Nested").closest("[inert]")).toBeNull();
    expect(inert(main())).toBe(true);
    view.rerender(<Page first />);
    expect(dialog("First").closest("[inert]")).toBeNull();
    expect(inert(main())).toBe(true);
    view.rerender(<Page />);
    expect(document.querySelectorAll("[inert]")).toHaveLength(1); // only the one that was inert already
  });

  it("a dialog that opens beside another one has the focus, and the first is blocked", () => {
    const view = render(<Page first />);
    view.rerender(<Page first second />);
    expect(document.activeElement).toBe(dialog("Second"));
    expect(dialog("First").closest("[inert]")).not.toBeNull();
    expect(dialog("Second").closest("[inert]")).toBeNull();
  });

  it("a dialog that was on the page, blocked, when it opens is lifted before it takes the focus", () => {
    const two = (open: boolean) => <div><Box name="First" /><Box name="Second" open={open} /></div>;
    const view = render(two(false));
    expect(dialog("Second").closest("[inert]")).not.toBeNull();
    let blockedThen: boolean | null = null;
    dialog("Second").addEventListener("focus", (e) => { blockedThen = !!(e.target as Element).closest("[inert]"); });
    view.rerender(two(true));
    expect(blockedThen).toBe(false);
    expect(dialog("First").closest("[inert]")).not.toBeNull();
  });

  it("closing the one underneath first leaves the top one open and the page blocked", () => {
    const view = render(<Page first />);
    view.rerender(<Page first second />);
    view.rerender(<Page second />);
    expect(dialog("Second").closest("[inert]")).toBeNull();
    expect(inert(main())).toBe(true);
    view.rerender(<Page />);
    expect(document.querySelectorAll("[inert]")).toHaveLength(1);
  });

  it("closing both at once leaves nothing blocked", () => {
    const view = render(<Page first nested />);
    view.rerender(<Page />);
    expect(document.querySelectorAll("[inert]")).toHaveLength(1);
  });

  it("gives the focus back after the page is lifted, not before (a blocked control can't take it)", () => {
    const view = render(<Page />);
    const opener = screen.getByRole("button", { name: "Opener" });
    opener.focus();
    view.rerender(<Page first />);
    let blockedThen: boolean | null = null;
    opener.addEventListener("focus", () => { blockedThen = !!opener.closest("[inert]"); });
    view.rerender(<Page />);
    expect(document.activeElement).toBe(opener);
    expect(blockedThen).toBe(false);
  });

  it("blocks what appears while it's open", async () => {
    const view = render(<Page first />);
    view.rerender(<Page first lateAlert="A new version is ready." />);
    await settle();
    expect(inert(screen.getByTestId("late-alert"))).toBe(true);
    const beside = document.createElement("div");
    document.body.append(beside);
    await settle();
    expect(inert(beside)).toBe(true);
    view.rerender(<Page lateAlert="A new version is ready." />);
    expect(inert(screen.getByTestId("late-alert"))).toBe(false);
    expect(inert(beside)).toBe(false);
  });

  it("is drawn over the notices it blocks (z-50), and over a dialog opened before it: a tap goes through what's inert", () => {
    const z = (name: string) => Number(screen.getByTestId(`overlay-${name}`).style.zIndex);
    const view = render(<Page second />);
    expect(z("Second")).toBeGreaterThan(50);
    view.rerender(<Page first second />); // First is before Second on the page, and opened after it
    expect(z("First")).toBeGreaterThan(z("Second"));
    view.rerender(<Page first />);
    view.rerender(<Page first nested />);
    expect(z("Nested")).toBeGreaterThan(50);
  });

  it("the edit sheet and its low-lira check: the sheet is blocked while the check asks", () => {
    const tx = { id: "t1", amount: 300, currency: "LBP", bucket: "WANTS", description: "Bistro", date: "2026-10-03" } as StoredTransaction;
    const data = { ...DEFAULT_DATA, income: 3000, transactions: [tx] } as LocalFinancials;
    render(<ThemeProvider><p>Behind</p><EditTransactionSheet transaction={tx} financials={data} onChange={vi.fn()} onClose={vi.fn()} /></ThemeProvider>);
    const sheet = screen.getByRole("dialog", { name: "Edit entry" });
    expect(inert(screen.getByText("Behind"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(inert(sheet)).toBe(true);
    const check = screen.getByRole("dialog", { name: "Confirm low LBP amount" });
    fireEvent.click(check.querySelectorAll("button")[0]);
    expect(sheet.closest("[inert]")).toBeNull();
    expect(inert(screen.getByText("Behind"))).toBe(true);
  });
});

describe("what an announcement behind it says is said at the page root", () => {
  it("a status that changes: politely, and only the one that changed", async () => {
    const view = render(<Page first status="Synced" live="Old" />);
    await settle();
    expect(said).toEqual([]);
    view.rerender(<Page first status="Backup failed" live="Old" />);
    await settle();
    expect(said).toEqual(["polite: Backup failed"]);
  });

  it("an alert stays urgent, and its buttons' labels are left out", async () => {
    const view = render(<Page first />);
    view.rerender(<Page first alert="Couldn't save on this device." />);
    await settle();
    expect(said).toEqual(["assertive: Couldn't save on this device."]);
  });

  it("aria-live decides over the role, and off says nothing", async () => {
    const view = render(<Page first />);
    view.rerender(<Page first live="Now" off="Quiet" />);
    await settle();
    expect(said).toEqual(["assertive: Now"]);
  });

  it("a region that appears beside the dialog is said", async () => {
    const view = render(<Page first />);
    view.rerender(<Page first late="You're offline." />);
    await settle();
    expect(said).toEqual(["polite: You're offline."]);
  });

  it("two at once are both said, each with its own urgency", async () => {
    const view = render(<Page first />);
    view.rerender(<Page first status="Synced" late="You're offline." alert="Couldn't save." />);
    await settle();
    expect(said.sort()).toEqual(["assertive: Couldn't save.", "polite: Synced | You're offline."]);
  });

  it("the same words again, after being emptied, are said again", async () => {
    const view = render(<Page first />);
    for (const status of ["Synced", "", "Synced"]) { view.rerender(<Page first status={status} />); await settle(); }
    expect(said).toEqual(["polite: Synced", "polite: Synced"]);
  });

  it("a second message takes the first one's place (the line is read whole)", async () => {
    const view = render(<Page first />);
    for (const status of ["One", "Two"]) { view.rerender(<Page first status={status} />); await settle(); }
    expect(document.querySelector('[data-dialog-says][aria-live="polite"]')!.textContent).toBe("Two");
  });

  it("it stops watching the page when the dialog closes", () => {
    const view = render(<Page first />);
    const stopped = vi.spyOn(MutationObserver.prototype, "disconnect");
    view.rerender(<Page />);
    expect(stopped).toHaveBeenCalledTimes(1);
    stopped.mockRestore();
  });

  it("a change that leaves the words as they were isn't said", async () => {
    render(<Page first status="Synced" />);
    const status = screen.getByTestId("status");
    act(() => { status.append(document.createElement("i")); });
    await settle();
    expect(said).toEqual([]);
  });

  it("a region inside another is said once, by itself", async () => {
    const view = render(<Page first />);
    view.rerender(<Page first inner="Inner" />);
    await settle();
    view.rerender(<Page first inner="Inner" outer="Outer" />);
    await settle();
    expect(said).toEqual(["polite: Inner", "polite: Outer"]);
  });

  it("nothing from inside the open dialog is repeated; from one underneath it is", async () => {
    function Sheet({ note, nested }: { note: string; nested: boolean }) {
      const ref = useRef<HTMLDivElement>(null);
      useDialogFocus(ref);
      return <div className="fixed"><div ref={ref} role="dialog" aria-modal="true" aria-label="Sheet"><p role="status">{note}</p></div>{nested && <Box name="Top" />}</div>;
    }
    const view = render(<Sheet note="" nested={false} />);
    view.rerender(<Sheet note="One" nested={false} />);
    await settle();
    expect(said).toEqual([]);
    view.rerender(<Sheet note="One" nested />);
    await settle();
    expect(said).toEqual([]); // opening the second one doesn't say what was already there
    view.rerender(<Sheet note="Two" nested />);
    await settle();
    expect(said).toEqual(["polite: Two"]);
    view.rerender(<Sheet note="Two" nested={false} />);
    view.rerender(<Sheet note="Three" nested={false} />);
    await settle();
    expect(said).toEqual(["polite: Two"]);
  });

  it("with no dialog open there is no line, and nothing is repeated", async () => {
    const view = render(<Page status="A" />);
    view.rerender(<Page status="B" alert="C" />);
    await settle();
    expect(lines()).toBe(0);
    expect(said).toEqual([]);
  });

  it("what is inert for another reason isn't repeated (it was silent before the dialog)", async () => {
    render(<Page first />);
    const note = document.createElement("p");
    note.setAttribute("role", "status");
    note.textContent = "Silent";
    act(() => { screen.getByTestId("taken").append(note); });
    await settle();
    expect(said).toEqual([]);
  });

  it("both lines are there, empty, before anything is said (a line made with its words isn't announced), and they aren't blocked", async () => {
    const view = render(<Page first status="Synced" />);
    expect(Array.from(document.querySelectorAll("body > [data-dialog-says]")).map((l) => `${l.getAttribute("aria-live")}:${l.textContent}`).sort()).toEqual(["assertive:", "polite:"]);
    view.rerender(<Page first status="Synced" late="You're offline." />);
    await settle();
    expect(document.querySelector("[data-dialog-says][inert]")).toBeNull();
  });
});

describe("the boundary: a message landing as a dialog closes is said once", () => {
  const roles = () => Array.from(document.querySelectorAll('[role="alert"]')).map((a) => a.textContent);

  it("a status that changes in the same step as the close: said once, by the line", async () => {
    const view = render(<Page first />);
    view.rerender(<Page status="Backed up" />);
    await settle();
    expect(said).toEqual(["polite: Backed up"]);
  });

  it("a status that changes just before the close, the page not told yet: said once, by the line", async () => {
    const view = render(<Page first />);
    await act(async () => {
      screen.getByTestId("status").textContent = "Backed up";
      view.rerender(<Page first={false} status="Backed up" />);
    });
    await settle();
    expect(said).toEqual(["polite: Backed up"]);
  });

  it("a status that changes just after the close: the line says nothing, it speaks for itself", async () => {
    const view = render(<Page first />);
    act(() => {
      view.rerender(<Page />);
    });
    screen.getByTestId("status").textContent = "Backed up";
    await settle();
    expect(said).toEqual([]);
  });

  it("an alert behind it that appears in the same step as the close: said by the line, and never again by itself", async () => {
    const view = render(<Page first />);
    view.rerender(<Page alert="Couldn't save." />);
    await settle();
    expect(said).toEqual(["assertive: Couldn't save."]);
    expect(roles()).toEqual([]);
    expect(screen.getByTestId("alert").getAttribute("aria-live")).toBe("assertive"); // as urgent as it was
  });

  it("an alert that appeared while it was open isn't said again by the close", async () => {
    const view = render(<Page first />);
    view.rerender(<Page first alert="Couldn't save." />);
    await settle();
    view.rerender(<Page alert="Couldn't save." />);
    await settle();
    expect(said).toEqual(["assertive: Couldn't save."]);
    expect(roles()).toEqual([]);
  });

  it("nor one that appeared beside the dialog", async () => {
    const view = render(<Page first />);
    view.rerender(<Page first lateAlert="A new version is ready." />);
    await settle();
    view.rerender(<Page lateAlert="A new version is ready." />);
    await settle();
    expect(said).toEqual(["assertive: A new version is ready."]);
    expect(roles()).toEqual([]);
  });

  it("an alert that was there all along isn't said by opening or closing; a new one after it is an alert again", async () => {
    const view = render(<Page alert="Couldn't save." />);
    view.rerender(<Page first alert="Couldn't save." />);
    await settle();
    expect(roles()).toEqual(["Couldn't save. Try again"]); // untouched while it's blocked
    view.rerender(<Page alert="Couldn't save." />);
    await settle();
    expect(said).toEqual([]);
    expect(roles()).toEqual([]);
    view.rerender(<Page />);
    view.rerender(<Page alert="Couldn't save again." />);
    await settle();
    expect(said).toEqual([]);
    expect(roles()).toEqual(["Couldn't save again. Try again"]);
  });

  it("an alert with nothing in it keeps its role", () => {
    const view = render(<Page first />);
    const empty = document.createElement("div");
    empty.setAttribute("role", "alert");
    main().append(empty);
    view.rerender(<Page />);
    expect(empty.getAttribute("role")).toBe("alert");
  });

  it("an alert that keeps its own aria-live keeps it", async () => {
    const own = document.createElement("div");
    own.setAttribute("role", "alert");
    own.setAttribute("aria-live", "polite");
    own.textContent = "Mild";
    const view = render(<Page />);
    main().append(own);
    view.rerender(<Page first />);
    view.rerender(<Page />);
    expect(own.getAttribute("role")).toBe("status");
    expect(own.getAttribute("aria-live")).toBe("polite");
  });

  it("an alert added beside the dialog in the same step as the close speaks for itself only: it was never blocked", async () => {
    const view = render(<Page first />);
    view.rerender(<Page lateAlert="A new version is ready." />);
    await settle();
    expect(said).toEqual([]);
    expect(roles()).toEqual(["A new version is ready.Reload"]);
  });

  it("an alert inside the dialog that opens is its own: not repeated, its role kept", async () => {
    function Asking() {
      const ref = useRef<HTMLDivElement>(null);
      useDialogFocus(ref);
      return <div className="fixed"><div ref={ref} role="dialog" aria-modal="true" aria-label="Asking"><p role="alert">Wrong amount</p></div></div>;
    }
    function Host() {
      const [on, setOn] = useState(false);
      return <div><button onClick={() => setOn(true)}>Ask</button><Box name="Under" />{on && <Asking />}</div>;
    }
    render(<Host />);
    fireEvent.click(screen.getByText("Ask"));
    await settle();
    expect(said).toEqual([]);
    expect(roles()).toEqual(["Wrong amount"]);
  });

  it("what was said at the close stays for a second, then both lines go; nothing said, they go at once", async () => {
    const view = render(<Page first />);
    expect(lines()).toBe(2);
    view.rerender(<Page />);
    expect(lines()).toBe(0);
    view.rerender(<Page first />);
    view.rerender(<Page status="Backed up" />);
    expect(lines()).toBe(2);
    act(() => { vi.advanceTimersByTime(900); });
    expect(lines()).toBe(2);
    act(() => { vi.advanceTimersByTime(200); });
    expect(lines()).toBe(0);
  });

  it("lines that something else took off the page are made again at the next dialog", async () => {
    const view = render(<Page first />);
    view.rerender(<Page status="Backed up" />);
    document.querySelector("[data-dialog-says]")?.remove();
    view.rerender(<Page second status="Backed up" />);
    expect(lines()).toBe(2);
    view.rerender(<Page second status="Stopped" />);
    await settle();
    expect(said).toEqual(["polite: Backed up", "polite: Stopped"]);
  });

  it("a dialog opened within that second keeps the lines", async () => {
    const view = render(<Page first />);
    view.rerender(<Page status="Backed up" />);
    view.rerender(<Page second status="Backed up" />);
    act(() => { vi.advanceTimersByTime(3000); });
    expect(lines()).toBe(2);
    view.rerender(<Page second status="Stopped" />);
    await act(async () => { await Promise.resolve(); });
    expect(said).toEqual(["polite: Backed up", "polite: Stopped"]);
  });
});
