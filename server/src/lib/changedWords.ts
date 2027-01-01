/**
 * The changed lines (docs/plans/arabic.md, part 3b), read from the database once and answered from memory: every opening of
 * ESSA in French or Arabic asks for them, and they change only when the owner publishes. One Render instance today, so one
 * copy. It's read again after an hour, and after every change.
 */
import { prisma } from "./prisma";
import { logger } from "./logger";
import type { Line } from "./wording";

export type Language = "fr" | "ar";
export interface Change { language: Language; english: string; /** null: back to ESSA's own line. */ line: Line | null }
type Lines = Record<Language, Record<string, Line>>;

const KEPT_FOR_MS = 60 * 60 * 1000;

export interface ChangedWords {
  /** Null when they can't be read: the table isn't there yet, or the database fails. */
  of(language: Language, now?: number): Promise<Record<string, Line> | null>;
  publish(changes: Change[]): Promise<void>;
}

export function createChangedWords(): ChangedWords {
  let held: { lines: Lines; at: number } | null = null;
  return {
    async of(language, now = Date.now()) {
      if (!held || now - held.at > KEPT_FOR_MS) {
        try {
          const lines: Lines = { fr: {}, ar: {} };
          for (const row of await prisma.changedWord.findMany()) lines[row.language as Language][row.english] = JSON.parse(row.line) as Line;
          held = { lines, at: now };
        } catch (err) {
          logger.warn("changed_words_unavailable", { reason: err instanceof Error ? err.name : "unknown" });
          return held?.lines[language] ?? null;
        }
      }
      return held.lines[language];
    },
    async publish(changes) {
      held = null;
      await prisma.$transaction(async (tx) => {
        for (const { language, english, line } of changes) {
          if (line === null) { await tx.changedWord.deleteMany({ where: { language, english } }); continue; }
          const row = { line: JSON.stringify(line), updatedAt: new Date() };
          await tx.changedWord.upsert({ where: { language_english: { language, english } }, create: { language, english, ...row }, update: row });
        }
      });
      held = null;
    },
  };
}
