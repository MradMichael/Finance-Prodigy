// The Privacy Policy, the Terms, Trust & Security and the account deletion page in French and Arabic (docs/plans/arabic.md,
// part 7). The English pages stay as they are (app/privacy, app/terms, app/security, app/delete-account) and are the ones
// that count, which each translation says at its top. They're kept apart from the screens' words, so the Languages page
// can't change them. legal-translations.test.tsx holds each translation to its English page: the same sections, the same
// paragraphs and lists, the same figures and links.
import type { Language } from "../language";

/**
 * A paragraph, or the lines of a list. In both, **bold**, [a link](/privacy) and `a path` as written here; nothing else.
 */
export type LegalPart = string | readonly string[];
export interface LegalPage { title: string; intro?: string; sections: readonly { title: string; body: readonly LegalPart[] }[] }
export type LegalName = "privacy" | "terms" | "security" | "deletion";
export type Translated = Exclude<Language, "en">;
export interface LegalWords {
  back: string;
  updated: (day: string) => string;
  /** What decides, and the two buttons between the translation and the English page. */
  englishDecides: string;
  readEnglish: string;
  readTranslation: string;
  pages: Record<LegalName, LegalPage>;
}

const PIECE = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)|`[^`]+`)/;
export interface LegalPiece { kind: "text" | "bold" | "link" | "code"; text: string; to?: string }
export function pieces(text: string): LegalPiece[] {
  return text.split(PIECE).filter(Boolean).map((p): LegalPiece => {
    if (p.startsWith("**")) return { kind: "bold", text: p.slice(2, -2) };
    if (p.startsWith("`")) return { kind: "code", text: p.slice(1, -1) };
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(p);
    return link ? { kind: "link", text: link[1], to: link[2] } : { kind: "text", text: p };
  });
}
