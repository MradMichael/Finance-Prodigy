// The lines the owner changed for everyone, on a device (publishedWords.ts): kept for the next opening, laid over ESSA's own,
// and never in the way when the server or the connection isn't there.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { askForPublished, readPublished } from "./publishedWords";
import { keepOwnWords } from "./ownWords";
import { loadWords, speak, t } from "./words";
import { FR } from "./words/fr";
import { AR } from "./words/ar";

const answer = (lines: unknown, ok = true) => vi.fn(async () => ({ ok, json: async () => ({ lines }) }));
let asked: ReturnType<typeof answer>;
const server = (next: ReturnType<typeof answer>) => { asked = next; vi.stubGlobal("fetch", next); };
const SHORT = "target {percent} · {amount}";
const AT = Date.UTC(2027, 0, 2);

beforeEach(() => localStorage.clear());
afterEach(() => { speak("en", {}); vi.unstubAllGlobals(); });

it("are asked for by language alone, kept, and shown from the next opening", async () => {
  server(answer({ Budget: "Mon budget" }));
  await loadWords("fr");
  expect(await askForPublished("fr", { now: AT })).toBe(true);
  const [url, init] = asked.mock.calls[0] as unknown as [string, RequestInit];
  expect([url, init.method, init.body, init.headers, init.credentials]).toEqual(["/api/words/fr", undefined, undefined, undefined, "omit"]);
  expect(t("Budget")).toBe(FR.Budget);
  await loadWords("fr");
  expect(t("Budget")).toBe("Mon budget");
  await loadWords("ar");
  expect(t("Budget")).toBe(AR.Budget);
});

it("are asked for once an hour at most, or at once when that's wanted", async () => {
  server(answer({}));
  const ask = async (now: number, atOnce = false) => { await askForPublished("fr", { now, atOnce }); return asked.mock.calls.length; };
  expect([await ask(AT), await ask(AT + 59 * 60_000), await ask(AT + 60_000, true), await ask(AT + 62 * 60_000)]).toEqual([1, 1, 2, 3]);
  // A clock set back doesn't stop them for good.
  expect(await ask(AT - 24 * 60 * 60_000)).toBe(4);
});

it("a server that fails, or answers something else, leaves what the device had", async () => {
  server(answer({ Budget: "Mon budget" }));
  await askForPublished("fr", { now: AT });
  const later = AT + 2 * 60 * 60_000;
  for (const bad of [answer({}, false), answer(null), answer("x"), vi.fn(async () => { throw new TypeError("offline"); }) as unknown as ReturnType<typeof answer>]) {
    server(bad);
    expect(await askForPublished("fr", { now: later })).toBe(false);
    expect(readPublished("fr")).toEqual({ Budget: "Mon budget" });
  }
  server(answer({}));
  expect(await askForPublished("fr", { now: later })).toBe(true);
  expect(readPublished("fr")).toEqual({});
});

it("a line that loses a figure, or stands for none of ESSA's, is ignored; one changed on this device comes first", async () => {
  server(answer({ [SHORT]: "cible", "A line that's gone": "x", Budget: 7, Setup: "Réglages à moi" }));
  await askForPublished("fr", { now: AT });
  keepOwnWords({ fr: { Setup: "À moi" }, ar: {} });
  await loadWords("fr");
  expect([t(SHORT, { percent: "5 %", amount: "1 $" }), t("Budget"), t("Setup"), t("A line that's gone")]).toEqual(["cible 5 % · 1 $", FR.Budget, "À moi", "A line that's gone"]);
});

it("what the device holds is read with care", async () => {
  for (const bad of ["{", "null", "[]", '{"at":"x","lines":3}']) {
    localStorage.setItem("essa_published_words_fr", bad);
    expect(readPublished("fr")).toEqual({});
  }
});
