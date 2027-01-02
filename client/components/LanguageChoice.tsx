"use client";
// The language, in Profile under the colour theme, and its names alone on the pages before signing in (docs/plans/arabic.md, part 8).
import { useTheme } from "../contexts/ThemeContext";
import { LANGUAGES, setStoredLanguage, type Language } from "../lib/language";
import { currentLanguage, t } from "../lib/words";
import { afterAppStorage } from "../lib/appStorage";

const reloadPage = () => window.location.reload();

/** The three names, each in its own words. */
function Names({ reload, look, ...group }: { reload: () => void; look: (on: boolean) => { className: string; style: React.CSSProperties } } & React.HTMLAttributes<HTMLDivElement>) {
  const active = currentLanguage();
  function choose(language: Language) {
    if (language !== active && setStoredLanguage(language)) afterAppStorage(reload);
  }
  return (
    <div role="group" {...group}>
      {LANGUAGES.map(({ key, name }) => {
        const { className, style } = look(key === active);
        return <button key={key} type="button" lang={key} aria-pressed={key === active} onClick={() => choose(key)} className={className} style={{ minHeight: 44, ...style }}>{name}</button>;
      })}
    </div>
  );
}

/** Under sign-in and sign-up, where Profile can't be opened yet. */
export function LanguageNames({ reload = reloadPage }: { reload?: () => void }) {
  const T = useTheme();
  return (
    <Names
      reload={reload} aria-label={t("Language")} className="flex justify-center gap-2 mt-4"
      look={(on) => ({ className: `px-3 text-xs hover:opacity-80 ${on ? "font-semibold" : "underline"}`, style: { color: T.text } })}
    />
  );
}

export default function LanguageChoice({ reload = reloadPage }: { reload?: () => void }) {
  const T = useTheme();
  return (
    <div className="rounded-2xl p-6 space-y-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
      <h2 id="language-heading" className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
        {t("Language")}
      </h2>
      <p className="text-xs" style={{ color: T.mute }}>{t("Kept on this device. ESSA reloads when it changes.")}</p>
      <Names
        reload={reload} aria-labelledby="language-heading" className="grid grid-cols-3 gap-3"
        look={(on) => ({
          className: "rounded-xl px-2 text-sm font-semibold transition-all hover:opacity-90 active:scale-95",
          style: { background: T.panelSoft, color: on ? T.jade : T.text, border: `2px solid ${on ? T.jade : "transparent"}` },
        })}
      />
    </div>
  );
}
