// The admin's Languages page (docs/plans/arabic.md, part 3b): finds a line in any of the three languages, changes one on this
// device, refuses one that loses a figure, puts the original back, and copies the changes.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, fireEvent, cleanup, waitFor } from "@testing-library/react";
import LanguagesPage from "./LanguagesPage";
import { ThemeProvider } from "../contexts/ThemeContext";
import { getStoredLanguage } from "../lib/language";
import { readOwnWords } from "../lib/ownWords";
import { FR } from "../lib/words/fr";
import { AR } from "../lib/words/ar";

const router = { replace: vi.fn(), push: vi.fn(), back: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const signIn = (isAdmin: boolean) => {
  localStorage.setItem("essa_users_v1", JSON.stringify([{ id: "u1", email: "u1@example.com", name: "U", pwHash: "x", createdAt: "2026-01-01T00:00:00.000Z", isAdmin }, { id: "u2", email: "u2@example.com", name: "V", pwHash: "x", createdAt: "2026-01-01T00:00:00.000Z", isAdmin: !isAdmin }]));
  localStorage.setItem("essa_session_v1", JSON.stringify({ userId: "u1", email: "u1@example.com", name: "U" }));
};
const go = vi.fn();
const open = async () => { render(<ThemeProvider><LanguagesPage go={go} /></ThemeProvider>); return screen.findByRole("heading", { name: "Languages" }); };
const search = (value: string) => fireEvent.change(screen.getByRole("searchbox", { name: "Search the lines" }), { target: { value } });
const lines = () => within(screen.getByRole("list", { name: "Lines" })).queryAllByRole("listitem");
const change = (language: "French" | "Arabic", english: string) => fireEvent.click(screen.getByRole("button", { name: `Change the ${language} for ${english}` }));
const TOKEN = "essa_st_v1";
const SAVE = { name: "Save on this device" };
const SHORT = "target {percent} · {amount}";

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); signIn(true); vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); })); });
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it("is for the account the admin page is for", async () => {
  signIn(false);
  render(<ThemeProvider><LanguagesPage go={go} /></ThemeProvider>);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  expect(screen.queryByRole("heading", { name: "Languages" })).toBeNull();
});

it("finds a line by its English, French or Arabic, whatever the accents, and by where it shows", async () => {
  await open();
  expect(screen.getByText(`${Object.keys(FR).length} lines`)).toBeTruthy();
  for (const words of ["savings rate", "TAUX D'EPARGNE", String(AR["Savings rate"])]) {
    search(words);
    expect(lines().some((l) => within(l).queryByText("Savings rate") !== null), words).toBe(true);
  }
  search("zzzz");
  expect(screen.getByText("No line matches.")).toBeTruthy();
  search("");
  fireEvent.change(screen.getByRole("combobox", { name: "Where the line shows" }), { target: { value: "Budget" } });
  expect(within(lines()[0]).getByText("Budget")).toBeTruthy();
  const before = lines().length;
  const more = screen.queryByRole("button", { name: "Show more" });
  if (more) { fireEvent.click(more); expect(lines().length).toBeGreaterThan(before); }
});

it("changes a line on this device, and puts the original back", async () => {
  await open();
  search(SHORT);
  change("French", SHORT);
  const box = screen.getByRole("textbox", { name: "French" });
  expect((box as HTMLTextAreaElement).value).toBe(FR[SHORT]);
  fireEvent.change(box, { target: { value: "objectif {percent}" } });
  expect(screen.getByText("{amount} is missing.")).toBeTruthy();
  expect(screen.getByRole("button", SAVE)).toBeDisabled();
  fireEvent.change(box, { target: { value: "objectif {percent} ({amount})" } });
  expect(screen.getByText(/objectif 12\s% \(42,00\s\$\)/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", SAVE));
  expect(readOwnWords().fr).toEqual({ [SHORT]: "objectif {percent} ({amount})" });
  expect(screen.getByText("You changed 1 line.")).toBeTruthy();
  search("");
  fireEvent.click(screen.getByRole("checkbox", { name: "Only the changed lines" }));
  expect(lines()).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: `Undo my change to the French for ${SHORT}` }));
  expect(readOwnWords().fr).toEqual({});
  expect(screen.getByText("You haven't changed a line yet.")).toBeTruthy();
});

it("a counted line has a box for each form, and every one must be right", async () => {
  const counted = Object.keys(AR).find((k) => typeof AR[k] !== "string" && k.startsWith("{n} "))!;
  await open();
  search(counted);
  change("Arabic", counted);
  const boxes = screen.getAllByRole("textbox").filter((b) => b.tagName === "TEXTAREA");
  expect(boxes).toHaveLength(Object.keys(AR[counted]).length);
  const many = screen.getByRole("textbox", { name: "Arabic, For 11 to 99" });
  fireEvent.change(many, { target: { value: "" } });
  expect(screen.getByText("This can't be empty.")).toBeTruthy();
  expect(screen.getByRole("button", SAVE)).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(readOwnWords().ar).toEqual({});
});

it("copies the changes, or shows them to copy by hand", async () => {
  localStorage.setItem("essa_own_words_v1", JSON.stringify({ fr: { Budget: "Mon budget", "A line that's gone": "Partie" }, ar: {} }));
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  await open();
  expect(screen.getByText("You changed 1 line.")).toBeTruthy();
  expect(screen.getByText(/Not used any more/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Copy my changes" }));
  await screen.findByText("Copied. Paste it where you want to send it.");
  expect(writeText).toHaveBeenCalledWith("[French] Budget\nBudget\n  -> Mon budget");
  writeText.mockRejectedValueOnce(new Error("no"));
  fireEvent.click(screen.getByRole("button", { name: "Copy my changes" }));
  expect((await screen.findByRole("textbox", { name: "Your changes, to copy" }) as HTMLTextAreaElement).value).toContain("Mon budget");
  fireEvent.click(screen.getByRole("button", { name: "Remove the French for A line that's gone" }));
  expect(readOwnWords().fr).toEqual({ Budget: "Mon budget" });
});

it("opens ESSA in the language, on this device", async () => {
  await open();
  fireEvent.click(screen.getByRole("button", { name: "Open in Arabic" }));
  expect(getStoredLanguage()).toBe("ar");
  await waitFor(() => expect(go).toHaveBeenCalledWith("/"));
  fireEvent.click(screen.getByRole("button", { name: "Open in English" }));
  expect(getStoredLanguage()).toBe("en");
});

describe("the owner's account", () => {
  /** A server that knows the owner, holds what's published, and notes what it's sent. */
  function server(lines: { fr: object; ar: object }, answer = 200) {
    const sent: { changes: { language: "fr" | "ar"; english: string; line: unknown }[] }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const reply = (status: number, body: object) => ({ ok: status === 200, status, json: async () => body });
      if (url === "/api/words/fr") return reply(200, { lines: lines.fr });
      if (url === "/api/words/ar") return reply(200, { lines: lines.ar });
      const body = JSON.parse(String(init?.body));
      if (body.email !== "u1@example.com" || body.token !== "the-token" || !body.strongToken) return reply(403, {});
      if (url === "/api/words/owner") return reply(200, { ok: true });
      sent.push(body);
      if (answer !== 200) return reply(answer, {});
      for (const c of body.changes) { const its = lines[c.language as "fr" | "ar"] as Record<string, unknown>; if (c.line === null) delete its[c.english]; else its[c.english] = c.line; }
      return reply(200, { ok: true });
    }));
    return sent;
  }
  beforeEach(() => sessionStorage.setItem(TOKEN, "the-token"));
  const publishAll = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Publish to everyone" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Publish to everyone" })).getByRole("button", { name: "Publish" }));
  };
  const own = (fr: object) => localStorage.setItem("essa_own_words_v1", JSON.stringify({ fr, ar: {} }));

  it("publishes a change after one question, and it's everyone's from then on", async () => {
    const sent = server({ fr: {}, ar: {} });
    own({ Budget: "Mon budget" });
    await open();
    await publishAll();
    await screen.findByText("Published. People see it within an opening or two of ESSA.");
    expect(sent[0].changes).toEqual([{ language: "fr", english: "Budget", line: "Mon budget" }]);
    expect(readOwnWords().fr).toEqual({});
    fireEvent.click(screen.getByRole("checkbox", { name: "Only the changed lines" }));
    expect(screen.getByText("French · changed for everyone")).toBeTruthy();
    expect(screen.getByText("Mon budget")).toBeTruthy();
  });

  it("puts a published line back to the original for everyone", async () => {
    const sent = server({ fr: { Budget: "Mon budget" }, ar: {} });
    await open();
    fireEvent.click(screen.getByRole("checkbox", { name: "Only the changed lines" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back to the original French for Budget" }));
    expect(readOwnWords().fr).toEqual({ Budget: FR.Budget });
    await publishAll();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].changes).toEqual([{ language: "fr", english: "Budget", line: null }]);
    await waitFor(() => expect(lines()).toHaveLength(0));
  });

  it("a refusal keeps the changes on the device, and says what to do", async () => {
    server({ fr: {}, ar: {} }, 403);
    own({ Budget: "Mon budget" });
    await open();
    await publishAll();
    await screen.findByText("The server didn't accept this account. Sign out and in again, then publish.");
    expect(readOwnWords().fr).toEqual({ Budget: "Mon budget" });
  });

  it("a published line whose English changed since can be cleared", async () => {
    const sent = server({ fr: { "A line that's gone": "Partie" }, ar: {} });
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Clear the published French for A line that's gone" }));
    await waitFor(() => expect(sent[0]?.changes).toEqual([{ language: "fr", english: "A line that's gone", line: null }]));
    await waitFor(() => expect(screen.queryByText("A line that's gone")).toBeNull());
  });

  it("anyone else has no Publish button", async () => {
    server({ fr: {}, ar: {} });
    sessionStorage.setItem(TOKEN, "someone-else");
    own({ Budget: "Mon budget" });
    await open();
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => url === "/api/words/owner")).toBe(true));
    expect(screen.getByRole("button", { name: "Copy my changes" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publish to everyone" })).toBeNull();
  });
});
