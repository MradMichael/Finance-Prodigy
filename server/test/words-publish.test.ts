// Changing a French or Arabic line for everyone (docs/plans/arabic.md, part 3b): the owner alone sends changes, all of them
// are taken or none, a line with a figure missing never is, and anyone can read the changed lines.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { lineIsRight, type Line } from "../src/lib/wording";
import { createChangedWords } from "../src/lib/changedWords";
import { wrongIn } from "../../client/lib/ownWords";
import { store } from "./support/fakePrisma";
import { hash } from "./support/http";

const OWNER = "owner@example.com";
let saved: string | undefined;
let app: ReturnType<typeof createApp>;
beforeEach(() => {
  saved = process.env.OWNER_EMAIL; process.env.OWNER_EMAIL = OWNER;
  store.seedUserSync({ email: OWNER, authTokenHash: hash("owner-token") });
  store.seedUserSync({ email: "other@example.com", authTokenHash: hash("other-token") });
  app = createApp();
});
afterEach(() => { if (saved === undefined) delete process.env.OWNER_EMAIL; else process.env.OWNER_EMAIL = saved; });

const publish = (changes: object[], who: object = { email: OWNER, token: "owner-token" }) => request(app).post("/api/words/publish").send({ ...who, changes });
const read = (language: string) => request(app).get(`/api/words/${language}`);
const BUDGET = { language: "fr", english: "Budget", line: "Mon budget" };
const COUNTED = { language: "ar", english: "{n} entries", line: { one: "عملية", two: "عمليتان", few: "{n} عمليات", many: "{n} عملية", other: "{n} عملية" } };

describe("publishing", () => {
  it("the owner's lines reach whoever asks, in their own language, and a line put back is gone", async () => {
    expect((await read("fr")).body).toEqual({ lines: {} });
    expect((await publish([BUDGET, COUNTED])).body).toEqual({ ok: true });
    expect((await read("fr")).body).toEqual({ lines: { Budget: "Mon budget" } });
    expect((await read("ar")).body).toEqual({ lines: { "{n} entries": COUNTED.line } });
    expect((await publish([{ ...BUDGET, line: "Le budget" }])).status).toBe(200);
    expect((await read("fr")).body).toEqual({ lines: { Budget: "Le budget" } });
    expect((await publish([{ ...BUDGET, line: null }])).status).toBe(200);
    expect((await read("fr")).body).toEqual({ lines: {} });
  });

  it("nobody else's, and nothing is written for them", async () => {
    for (const who of [{ email: "other@example.com", token: "other-token" }, { email: OWNER, token: "wrong" }]) {
      const res = await publish([BUDGET], who);
      expect([res.status, res.body.code]).toEqual([403, "not_owner"]);
    }
    expect((await publish([BUDGET], {})).status).toBe(422);
    expect(store.writes).toEqual([]);
  });

  it("one wrong line and none are taken; it says which", async () => {
    const res = await publish([BUDGET, { language: "fr", english: "{amount} left", line: "il reste" }]);
    expect([res.status, res.body.code, res.body.lines]).toEqual([422, "wrong_line", ["{amount} left"]]);
    for (const bad of [[], [{ ...BUDGET, language: "de" }], [{ ...BUDGET, line: 5 }], [{ ...BUDGET, line: "x".repeat(3001) }], [{ language: "fr", line: "x" }]]) expect((await publish(bad)).status).toBe(422);
    expect(store.writes).toEqual([]);
  });
});

describe("reading", () => {
  it("asks the database once, until something is published or an hour passes", async () => {
    await read("fr"); await read("ar"); await read("fr");
    expect(store.changedWordsReads).toBe(1);
    await publish([BUDGET]);
    expect((await read("fr")).body).toEqual({ lines: { Budget: "Mon budget" } });
    expect(store.changedWordsReads).toBe(2);
    const words = createChangedWords();
    await words.of("fr", 0); await words.of("fr", 60 * 60 * 1000); await words.of("fr", 60 * 60 * 1000 + 1);
    expect(store.changedWordsReads).toBe(4);
  });

  it("with no table yet, says so, and answers once it's there", async () => {
    store.changedWordsFails = new Error("The table `public.changed_words` does not exist");
    expect((await read("fr")).status).toBe(503);
    store.changedWordsFails = null;
    expect((await read("fr")).body).toEqual({ lines: {} });
  });

  it("a database that fails later leaves the lines it gave", async () => {
    const words = createChangedWords();
    await words.publish([{ language: "fr", english: "Budget", line: "Mon budget" }]);
    await words.of("fr", 0);
    store.changedWordsFails = new Error("down");
    expect(await words.of("fr", 3 * 60 * 60 * 1000)).toEqual({ Budget: "Mon budget" });
  });

  it("there are two languages", async () => {
    for (const language of ["en", "de", "owner"]) expect((await read(language)).status).toBe(404);
  });
});

describe("the rules", () => {
  it("are the page's own", () => {
    const cases: [string, string, string][] = [
      ["Budget", "", "Mon budget"], ["Budget", "", " "], ["Budget", "", "Mon {budget}"], ["Budget", "", "Mon } budget"],
      ["{amount} of {target}", "", "{amount} sur {target}"], ["{amount} of {target}", "", "{amount}"], ["{amount} of {target}", "", "{amont} sur {target}"],
      ["{n} entries", "one", "une opération"], ["{n} entries", "few", "des opérations"], ["{n} entries", "other", "{n} opérations"],
    ];
    for (const [english, form, text] of cases) {
      const line: Line = form ? { other: "{n}", [form]: text } : text;
      expect([english, form, text, lineIsRight(english, line)]).toEqual([english, form, text, wrongIn(english, form, text, text).length === 0]);
    }
    expect([lineIsRight("{n} entries", { one: "une" }), lineIsRight("{n} entries", { other: "{n}", lots: "{n}" }), lineIsRight("{n} entries", {})]).toEqual([false, false, false]);
  });
});
