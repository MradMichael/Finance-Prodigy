// Each refusal the server can send is in lib/serverMessages.ts, so it can be shown in French and Arabic.
import { it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { SERVER_MESSAGES, serverSays } from "./serverMessages";
import { said, speak } from "./words";
import { AR } from "./words/ar";
import { FR } from "./words/fr";

const SERVER = path.join(process.cwd(), "../server/src");
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(path.join(dir, f.name)) : [path.join(dir, f.name)]));
afterEach(() => speak("en", {}));

/** The emailed code's answers, which the app words itself by their `code` (lib/emailCode.ts, lib/syncService.ts). */
const BY_CODE = [
  "A code was just sent. Please wait before asking for another.",
  "The code couldn't be sent.",
  "This code no longer works. Ask for a new one.",
  "That isn't the code we sent.",
  "Backup hasn't started. Confirm your email address first.",
];

it("every sentence the server refuses with is listed, and no other", () => {
  // routes/words.ts answers the admin's Languages page alone, which is in English.
  const sent = files(SERVER).filter((f) => f.endsWith(".ts") && !f.endsWith(path.join("routes", "words.ts")))
    .flatMap((f) => [...fs.readFileSync(f, "utf8").matchAll(/(?:error: |_SENTENCE = )"([^"]+)"/g)].map((m) => m[1]));
  expect(new Set([...SERVER_MESSAGES, ...BY_CODE])).toEqual(new Set(sent));
});

it("a locked account's minutes are said in the picked language, and every other answer stays as it came", () => {
  const source = fs.readFileSync(path.join(SERVER, "lib/accountLimit.ts"), "utf8");
  expect(source).toContain("`Too many failed attempts for this account. Try again in ${minutes} minute${minutes === 1 ? \"\" : \"s\"}.`");
  for (const text of [1, 15].map((n) => `Too many failed attempts for this account. Try again in ${n} minute${n === 1 ? "" : "s"}.`)) {
    expect(serverSays(text)).toBe(text);
    for (const [language, words] of [["fr", FR], ["ar", AR]] as const) {
      speak(language, words);
      expect(serverSays(text)).not.toMatch(/Too many|\{n\}/);
      expect(said(SERVER_MESSAGES[0])).not.toBe(SERVER_MESSAGES[0]);
    }
    speak("en", {});
  }
  expect(serverSays("*")).toBe("*");
});
