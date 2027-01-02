// docs/plans/email-code.md: what goes to ESSA's Google script and what its answers mean, then the script itself, run here
// with stand-ins for Google's services. No test reaches Google or sends an email.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gmailScriptSender } from "../src/lib/emailSender";

const URL_OK = "https://script.google.com/macros/s/AKfycbx_made-up-id/exec";
const KEY = "a".repeat(64);
const before = { url: process.env.EMAIL_CODE_URL, key: process.env.EMAIL_CODE_KEY };
let lines: string[];
beforeEach(() => {
  process.env.EMAIL_CODE_URL = URL_OK; process.env.EMAIL_CODE_KEY = KEY; lines = [];
  for (const out of [process.stdout, process.stderr]) vi.spyOn(out, "write").mockImplementation((t) => { lines.push(String(t)); return true; });
});
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  if (before.url === undefined) delete process.env.EMAIL_CODE_URL; else process.env.EMAIL_CODE_URL = before.url;
  if (before.key === undefined) delete process.env.EMAIL_CODE_KEY; else process.env.EMAIL_CODE_KEY = before.key;
});

const answers = (body: string, status = 200) => {
  const f = vi.fn(async (_url: string, _init: RequestInit) => new Response(body, { status }));
  vi.stubGlobal("fetch", f);
  return f;
};

describe("ready", () => {
  it("with the script's address and a long key", () => { expect(gmailScriptSender.ready()).toBe(true); });
  it.each([
    ["no address", "", KEY],
    ["another site", "https://example.com/macros/s/x/exec", KEY],
    ["not https", URL_OK.replace("https", "http"), KEY],
    ["the test address, which only its owner can open", URL_OK.replace("/exec", "/dev"), KEY],
    ["no key", URL_OK, ""],
    ["a short key", URL_OK, "short"],
    ["a key pasted with a space", URL_OK, KEY + " "],
  ])("not with %s", (_n, url, key) => {
    process.env.EMAIL_CODE_URL = url; process.env.EMAIL_CODE_KEY = key;
    expect(gmailScriptSender.ready()).toBe(false);
  });
});

describe("sending", () => {
  it("gives the script the key, the address and the code, and nothing else", async () => {
    const f = answers('{"ok":true}');
    expect(await gmailScriptSender.send("a@example.com", "123456")).toBe("sent");
    expect(f.mock.calls[0][0]).toBe(URL_OK);
    expect(JSON.parse(String(f.mock.calls[0][1].body))).toEqual({ key: KEY, to: "a@example.com", code: "123456" });
  });
  it("and the language, for someone who uses ESSA in French or Arabic", async () => {
    const f = answers('{"ok":true}');
    await gmailScriptSender.send("a@example.com", "123456", "ar");
    expect(JSON.parse(String(f.mock.calls[0][1].body))).toEqual({ key: KEY, to: "a@example.com", code: "123456", language: "ar" });
  });
  it.each([
    ["the day's emails are used up", '{"ok":false,"reason":"full"}', 200, "full"],
    ["the key is wrong", '{"ok":false,"reason":"key"}', 200, "failed"],
    ["Google answers with a page of its own", "<html>Sign in</html>", 200, "failed"],
    ["Google has an error", "", 500, "failed"],
  ])("%s", async (_n, body, status, says) => {
    answers(body, status);
    expect(await gmailScriptSender.send("a@example.com", "123456")).toBe(says);
  });
  it("no answer in time is unsure; no connection is a failure", async () => {
    vi.stubGlobal("fetch", async () => { throw new DOMException("late", "TimeoutError"); });
    expect(await gmailScriptSender.send("a@example.com", "123456")).toBe("unsure");
    vi.stubGlobal("fetch", async () => { throw new TypeError("fetch failed"); });
    expect(await gmailScriptSender.send("a@example.com", "123456")).toBe("failed");
  });
  it("whatever happens, no line holds the code, the address, the key or the script's address", async () => {
    answers(`{"ok":false,"reason":"123456 a@example.com ${KEY}"}`);
    await gmailScriptSender.send("a@example.com", "123456");
    vi.stubGlobal("fetch", async () => { throw new TypeError(`fetch failed ${URL_OK}`); });
    await gmailScriptSender.send("a@example.com", "123456");
    expect(lines).toHaveLength(2);
    for (const secret of ["123456", "a@example.com", KEY, "made-up-id"]) expect(lines.join("")).not.toContain(secret);
  });
});

describe("the script", () => {
  type Mail = { to: string; name: string; subject: string; body: string; htmlBody?: string };
  function script({ quota = 100, fails = false }: { quota?: number; fails?: boolean } = {}) {
    const mails: Mail[] = [], logged: string[] = [], props = new Map<string, string>();
    let n = 0;
    const src = readFileSync(join(__dirname, "../email-script/Code.gs"), "utf8");
    const { setUp, doPost } = new Function("Utilities", "PropertiesService", "MailApp", "ContentService", "console", `${src}\nreturn { setUp, doPost };`)(
      { getUuid: () => `0000000${++n}-aaaa-4bbb-8ccc-dddddddddddd` },
      { getScriptProperties: () => ({ setProperty: (k: string, v: string) => props.set(k, v), getProperty: (k: string) => props.get(k) ?? null }) },
      { getRemainingDailyQuota: () => quota, sendEmail: (m: Mail) => { if (fails) throw new Error("no"); mails.push(m); } },
      { MimeType: { JSON: "json" }, createTextOutput: (t: string) => ({ setMimeType: () => t }) },
      { log: (t: string) => logged.push(t) },
    ) as { setUp: () => void; doPost: (e: unknown) => string };
    const post = (body: unknown) => JSON.parse(doPost({ postData: { contents: typeof body === "string" ? body : JSON.stringify(body) } }));
    return { mails, logged, setUp, post, key: () => props.get("KEY") };
  }

  it("setUp makes a key the server accepts, and shows it", () => {
    const s = script(); s.setUp();
    process.env.EMAIL_CODE_KEY = s.key();
    expect(gmailScriptSender.ready()).toBe(true);
    expect(s.logged[0]).toBe(`EMAIL_CODE_KEY: ${s.key()}`);
  });
  it("with the key, sends the code to the one address", () => {
    const s = script(); s.setUp();
    expect(s.post({ key: s.key(), to: "a@example.com", code: "012345" })).toEqual({ ok: true });
    expect(s.mails).toHaveLength(1);
    expect(s.mails[0]).toMatchObject({ to: "a@example.com", name: "ESSA", subject: "Your ESSA code: 012345" });
    expect(s.mails[0].body).toContain("012345");
    expect(s.mails[0].body).toContain("15 minutes");
  });
  it("in French or Arabic when that's asked for, and in English for anything else", () => {
    const s = script(); s.setUp();
    const mail = (language: unknown) => { expect(s.post({ key: s.key(), to: "a@example.com", code: "012345", language })).toEqual({ ok: true }); return s.mails[s.mails.length - 1]; };
    const english = mail(undefined);
    expect(mail("fr")).toMatchObject({ to: "a@example.com", name: "ESSA", subject: "Votre code ESSA : 012345" });
    expect(mail("ar")).toMatchObject({ to: "a@example.com", name: "ESSA", subject: "رمز ESSA: 012345" });
    for (const { body } of s.mails.slice(1)) { expect(body).toContain("012345"); expect(body).toContain("15"); expect(body).not.toMatch(/Your|code is|undefined/); }
    // Arabic reads from the right, which plain text can't ask for.
    expect(s.mails[2].htmlBody).toContain('dir="rtl"');
    expect(s.mails[2].htmlBody).toContain("012345");
    for (const other of ["en", "de", "", "toString", "__proto__", 7, null, { fr: 1 }]) expect(mail(other)).toEqual(english);
  });
  it("without the key, or before setUp, sends nothing", () => {
    const s = script();
    expect(s.post({ to: "a@example.com", code: "012345" })).toEqual({ ok: false, reason: "key" });
    s.setUp();
    for (const key of [undefined, "", "wrong"]) expect(s.post({ key, to: "a@example.com", code: "012345" })).toEqual({ ok: false, reason: "key" });
    expect(s.mails).toEqual([]);
  });
  it("even with the key, sends only a code, and only to one address", () => {
    const s = script(); s.setUp();
    const key = s.key();
    for (const ask of [{ to: "a@example.com,b@example.com", code: "012345" }, { to: "a@example.com", code: "Click here" }, { to: "A <a@example.com>", code: "012345" }, { to: "", code: "012345" }]) {
      expect(s.post({ key, ...ask })).toEqual({ ok: false, reason: "request" });
    }
    expect(s.post("not json")).toEqual({ ok: false, reason: "request" });
    expect(s.mails).toEqual([]);
  });
  it("says when the day's emails are used up, or Gmail refused", () => {
    const full = script({ quota: 0 }); full.setUp();
    expect(full.post({ key: full.key(), to: "a@example.com", code: "012345" })).toEqual({ ok: false, reason: "full" });
    const no = script({ fails: true }); no.setUp();
    expect(no.post({ key: no.key(), to: "a@example.com", code: "012345" })).toEqual({ ok: false, reason: "mail" });
  });
});
