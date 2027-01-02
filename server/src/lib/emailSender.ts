/**
 * Sends the code that confirms an email address (docs/plans/email-code.md), through a small Google Apps Script in ESSA's
 * own Gmail (server/email-script/Code.gs). The script holds the message's words and takes only an address, a code and a
 * language, so its key can't be used to send anything else. Off until both settings are there: EMAIL_CODE_URL, the script's address,
 * and EMAIL_CODE_KEY, the key it made. Neither is ever logged, nor is a code.
 */
import { logger } from "./logger";

/** "unsure": no answer in time, so it may have gone. "full": the service's own limit for the day. */
export type SendResult = "sent" | "unsure" | "failed" | "full";
/** What the message can be in, English aside. A script from before this sends English. */
export const EMAIL_LANGUAGES = ["fr", "ar"] as const;
export type EmailLanguage = (typeof EMAIL_LANGUAGES)[number];
export interface CodeSender {
  ready(): boolean;
  send(to: string, code: string, language?: EmailLanguage): Promise<SendResult>;
}

const SCRIPT_URL = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;
const MIN_KEY_CHARS = 32;
const ANSWER_WITHIN_MS = 25_000;

const settings = () => ({ url: process.env.EMAIL_CODE_URL ?? "", key: process.env.EMAIL_CODE_KEY ?? "" });

export const gmailScriptSender: CodeSender = {
  ready() {
    const { url, key } = settings();
    return SCRIPT_URL.test(url) && key.length >= MIN_KEY_CHARS && !/\s/.test(key);
  },
  async send(to, code, language) {
    const { url, key } = settings();
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, to, code, language }),
        signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
      });
      // Google answers 200 with a page of its own when the script is gone or closed to callers.
      const answer = (await res.json().catch(() => null)) as { ok?: unknown; reason?: unknown } | null;
      if (answer?.ok === true) return "sent";
      if (answer?.reason === "full") return "full";
      logger.warn("email_code_refused_by_sender", { status: res.status, reason: answer?.reason === "key" || answer?.reason === "request" || answer?.reason === "mail" ? answer.reason : "not_the_script" });
      return "failed";
    } catch (err) {
      const name = (err as { name?: unknown } | null)?.name;
      if (name === "TimeoutError" || name === "AbortError") return "unsure";
      logger.warn("email_code_sender_unreachable", {});
      return "failed";
    }
  },
};
