"use client";
// The language, in Profile under the colour theme (docs/plans/arabic.md, part 2; out of sight until lib/language.ts shows it).
import { useEffect, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import { LANGUAGES, languagesShown, setStoredLanguage, type Language } from "../lib/language";
import { currentLanguage, t } from "../lib/words";
import { afterAppStorage } from "../lib/appStorage";

const reloadPage = () => window.location.reload();

export default function LanguageChoice({ reload = reloadPage }: { reload?: () => void }) {
  const T = useTheme();
  const [shown, setShown] = useState(false);
  useEffect(() => { setShown(languagesShown()); }, []);
  if (!shown) return null;

  const active = currentLanguage();
  function choose(language: Language) {
    if (language !== active && setStoredLanguage(language)) afterAppStorage(reload);
  }
  return (
    <div className="rounded-2xl p-6 space-y-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
      <h2 id="language-heading" className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
        {t("Language")}
      </h2>
      <p className="text-xs" style={{ color: T.mute }}>{t("Kept on this device. ESSA reloads when it changes.")}</p>
      <div role="group" aria-labelledby="language-heading" className="grid grid-cols-3 gap-3">
        {LANGUAGES.map(({ key, name }) => (
          <button
            key={key} type="button" lang={key} aria-pressed={key === active} onClick={() => choose(key)}
            className="rounded-xl px-2 text-sm font-semibold transition-all hover:opacity-90 active:scale-95"
            style={{ minHeight: 44, background: T.panelSoft, color: key === active ? T.jade : T.text, border: `2px solid ${key === active ? T.jade : "transparent"}` }}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
