"use client";
// A legal page in the picked language (docs/plans/arabic.md, part 7; lib/legal/text.ts). In English it's the page itself. In
// French and Arabic it's the translation, which says that the English page decides and opens it.
import { Fragment, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "../contexts/ThemeContext";
import { LEGAL_AR } from "../lib/legal/ar";
import { LEGAL_FR } from "../lib/legal/fr";
import { pieces, type LegalName } from "../lib/legal/text";
import { monthLong } from "../lib/figures";
import { backward, currentLanguage, spaced } from "../lib/words";

const SERIF: CSSProperties = { fontFamily: "Spectral, Georgia, serif" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "31 December 2026" in the language on the screen. */
const dayWritten = (english: string) => { const [day, month, year] = english.split(" "); return `${day} ${monthLong(MONTHS.indexOf(month) + 1)} ${year}`; };

function Text({ children }: { children: string }) {
  const T = useTheme();
  const link: CSSProperties = { color: T.jade, textDecoration: "underline" };
  return <>{pieces(spaced(children)).map(({ kind, text, to }, i) => (
    <Fragment key={i}>{
      kind === "bold" ? <strong style={{ color: T.text }}>{text}</strong>
      : kind === "code" ? <code dir="ltr" className="px-1 py-0.5 rounded text-xs" style={{ background: T.panelSoft }}>{text}</code>
      : kind === "link" && to ? (to.startsWith("/") ? <Link href={to} style={link}>{text}</Link> : <a href={to} style={link}>{text}</a>)
      : text
    }</Fragment>
  ))}</>;
}

export default function InPickedLanguage({ page, updated, children }: { page: LegalName; updated?: string; children: ReactNode }) {
  const T = useTheme();
  const router = useRouter();
  const [inEnglish, setInEnglish] = useState(false);
  const language = currentLanguage();
  if (language === "en") return <>{children}</>;

  const words = language === "fr" ? LEGAL_FR : LEGAL_AR;
  const { title, intro, sections } = words.pages[page];
  const swap = (
    <button type="button" onClick={() => { setInEnglish(!inEnglish); window.scrollTo?.(0, 0); }} className="text-xs underline" style={{ color: T.jade, minHeight: 44 }}>
      {inEnglish ? words.readTranslation : words.readEnglish}
    </button>
  );
  if (inEnglish) return (
    <div style={{ background: T.ink }}>
      <div className="max-w-2xl mx-auto px-4">{swap}</div>
      <div lang="en" dir="ltr">{children}</div>
    </div>
  );
  return (
    <div className="min-h-screen" style={{ background: T.ink }}>
      <header className="flex items-center gap-3 px-6 py-3 sticky top-0 z-10" style={{ background: T.panel, borderBottom: `1px solid ${T.line}` }}>
        <button onClick={() => router.back()} className="text-sm px-3 py-1.5 rounded-lg transition-opacity" style={{ color: T.mute }}>{backward()} {words.back}</button>
        <span className="text-sm font-medium" style={{ color: T.text }}>{title}</span>
      </header>
      <main className="max-w-2xl mx-auto px-4 py-10 space-y-8">
        <div>
          <h1 className="text-2xl" style={{ ...SERIF, color: T.text }}>{title}</h1>
          {updated && <p className="text-xs mt-1" style={{ color: T.mute }}>{spaced(words.updated(dayWritten(updated)))}</p>}
          {intro && <p className="text-sm mt-2" style={{ color: T.mute }}><Text>{intro}</Text></p>}
          <p className="text-sm mt-3" style={{ color: T.text }}>{words.englishDecides}</p>
          {swap}
        </div>
        {sections.map((section) => (
          <section key={section.title}>
            <h2 className="text-base font-semibold mb-3" style={{ ...SERIF, color: T.text }}>{spaced(section.title)}</h2>
            <div className="text-sm leading-relaxed space-y-3" style={{ color: T.mute }}>
              {section.body.map((part, i) => typeof part === "string"
                ? <p key={i}><Text>{part}</Text></p>
                : <ul key={i} className="list-disc ps-5 space-y-1">{part.map((line) => <li key={line}><Text>{line}</Text></li>)}</ul>)}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
}
