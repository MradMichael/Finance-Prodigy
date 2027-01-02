// The language of the screens (docs/plans/arabic.md, part 2). Kept on the device like the colour theme, never in the backup.
// English always, until someone chooses another: the phone's own language is never followed (owner, 1 Jan 2027).
//
// The choice stays out of sight until French and Arabic are both complete. Until then opening the site with ?languages=on
// shows it on that device, and ?languages=off puts the device back to English.
export type Language = "en" | "fr" | "ar";

/** Each in its own words, so anyone can find theirs. */
export const LANGUAGES: readonly { key: Language; name: string }[] = [
  { key: "en", name: "English" },
  { key: "fr", name: "Français" },
  { key: "ar", name: "العربية" },
];

/** True once French and Arabic are both complete: the choice shows for everyone. */
export const LANGUAGES_READY: boolean = false;

const KEY = "essa_language";
const PREVIEW_KEY = "essa_languages_preview";

/** While the words load, the page is there but not seen, so it doesn't show in English first (globals.css). */
export const WAIT_ATTRIBUTE = "data-language-wait";
/** A page whose own code never arrives shows in English after this long rather than staying blank. */
const WAIT_MOST_MS = 8000;

function stored(key: string): string | null {
  try { return typeof window === "undefined" ? null : localStorage.getItem(key); } catch { return null; }
}

/** Whether this device offers the choice. */
export function languagesShown(): boolean { return LANGUAGES_READY || stored(PREVIEW_KEY) === "on"; }

export const directionOf = (language: Language): "ltr" | "rtl" => (language === "ar" ? "rtl" : "ltr");

export function getStoredLanguage(): Language {
  const kept = stored(KEY);
  return languagesShown() && LANGUAGES.some((l) => l.key === kept) ? kept as Language : "en";
}

/** False when the device wouldn't keep it. */
export function setStoredLanguage(language: Language): boolean {
  try { localStorage.setItem(KEY, language); return true; } catch { return false; }
}

/** As opening the site with ?languages=on: this device offers the choice. False when the device wouldn't keep it. */
export function showLanguagesHere(): boolean {
  try { localStorage.setItem(PREVIEW_KEY, "on"); return true; } catch { return false; }
}

/** Runs in the page's head, before anything shows: the ?languages switch, the page's language and direction, and the wait. */
export const LANGUAGE_SCRIPT = `(function(){try{var s=localStorage,d=document.documentElement,q=/[?&]languages=(on|off)(&|$)/.exec(location.search);if(q)s.setItem('${PREVIEW_KEY}',q[1]);var l=(${LANGUAGES_READY}||s.getItem('${PREVIEW_KEY}')==='on')&&s.getItem('${KEY}');if(l==='fr'||l==='ar'){d.lang=l;if(l==='ar')d.dir='rtl';d.setAttribute('${WAIT_ATTRIBUTE}','');setTimeout(function(){d.removeAttribute('${WAIT_ATTRIBUTE}')},${WAIT_MOST_MS});}}catch(e){}})();`;
