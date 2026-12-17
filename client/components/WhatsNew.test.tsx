// What's new (plan docs/plans/whats-new.md): after an update, a short card lists what changed, once. Got it closes
// it for that version. A new account sees nothing; it waits while the Reload notice is up.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import WhatsNew from "./WhatsNew";
import UpdateNotice from "./UpdateNotice";
import { ThemeProvider } from "../contexts/ThemeContext";
import { RELEASES, SEEN_KEY, WHATS_NEW } from "../lib/whatsNew";

const NEWEST = RELEASES[0];

function fakeWorker(waiting: boolean) {
  const reg = { waiting: waiting ? { postMessage: vi.fn(), state: "installed" } : null, installing: null, addEventListener: vi.fn(), removeEventListener: vi.fn(), update: vi.fn(async () => {}) };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { controller: {}, ready: Promise.resolve(reg), addEventListener: vi.fn(), removeEventListener: vi.fn() },
  });
}

beforeEach(() => { localStorage.clear(); fakeWorker(false); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const show = async (hasData: boolean, opts: { blocked?: boolean; withNotice?: boolean } = {}) => {
  render(
    <ThemeProvider>
      <WhatsNew hasData={hasData} blocked={opts.blocked ?? false} />
      {opts.withNotice && <UpdateNotice />}
    </ThemeProvider>,
  );
  await act(async () => {});
};

it("an account with entries, the first time this ships: the newest notes, once, and Got it stores the newest id", async () => {
  await show(true);
  const card = screen.getByRole("dialog", { name: WHATS_NEW.title });
  for (const line of NEWEST.lines) expect(card.textContent).toContain(line);
  fireEvent.click(screen.getByRole("button", { name: WHATS_NEW.ok }));
  expect(screen.queryByRole("dialog", { name: WHATS_NEW.title })).toBeNull();
  expect(localStorage.getItem(SEEN_KEY)).toBe(NEWEST.id);
  cleanup();
  await show(true);
  expect(screen.queryByRole("dialog", { name: WHATS_NEW.title })).toBeNull();
});

it("a new account sees nothing, and the newest note is stored as seen", async () => {
  await show(false);
  expect(screen.queryByRole("dialog", { name: WHATS_NEW.title })).toBeNull();
  expect(localStorage.getItem(SEEN_KEY)).toBe(NEWEST.id);
});

it("the key is kept on the device beside the data, where the phone app keeps it too", async () => {
  expect(SEEN_KEY.startsWith("essa_")).toBe(true);
});

it("not while the Reload notice is up", async () => {
  fakeWorker(true);
  await show(true, { withNotice: true });
  expect(screen.getByText("A new version of ESSA is ready. Reload to use it.")).toBeTruthy();
  expect(screen.queryByRole("dialog", { name: WHATS_NEW.title })).toBeNull();
  expect(localStorage.getItem(SEEN_KEY)).toBeNull();
});

it("not while the update screen is up", async () => {
  await show(true, { blocked: true });
  expect(screen.queryByRole("dialog", { name: WHATS_NEW.title })).toBeNull();
  expect(localStorage.getItem(SEEN_KEY)).toBeNull();
});
