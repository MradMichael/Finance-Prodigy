// The language of the screens (docs/plans/arabic.md, part 2). Kept on the device like the colour theme, never in the backup.
// English always, until someone chooses another: the phone's own language is never followed (owner, 1 Jan 2027).
export type Language = "en" | "fr" | "ar";

/** Each in its own words, so anyone can find theirs. */
export const LANGUAGES: readonly { key: Language; name: string }[] = [
  { key: "en", name: "English" },
  { key: "fr", name: "Français" },
  { key: "ar", name: "العربية" },
];

const KEY = "essa_language";

/** While the words load, the page is there but not seen, so it doesn't show in English first (globals.css). */
export const WAIT_ATTRIBUTE = "data-language-wait";
/** A page whose own code never arrives shows in English after this long rather than staying blank. */
const WAIT_MOST_MS = 8000;

function stored(key: string): string | null {
  try { return typeof window === "undefined" ? null : localStorage.getItem(key); } catch { return null; }
}

export const directionOf = (language: Language): "ltr" | "rtl" => (language === "ar" ? "rtl" : "ltr");

export function getStoredLanguage(): Language {
  const kept = stored(KEY);
  return LANGUAGES.some((l) => l.key === kept) ? kept as Language : "en";
}

/** False when the device wouldn't keep it. */
export function setStoredLanguage(language: Language): boolean {
  try { localStorage.setItem(KEY, language); return true; } catch { return false; }
}

/** Runs in the page's head, before anything shows: the page's language and direction, and the wait. */
export const LANGUAGE_SCRIPT = `(function(){try{var s=localStorage,d=document.documentElement,l=s.getItem('${KEY}');if(l==='fr'||l==='ar'){d.lang=l;if(l==='ar')d.dir='rtl';d.setAttribute('${WAIT_ATTRIBUTE}','');setTimeout(function(){d.removeAttribute('${WAIT_ATTRIBUTE}')},${WAIT_MOST_MS});}}catch(e){}})();`;
