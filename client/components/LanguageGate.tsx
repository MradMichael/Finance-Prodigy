"use client";
// Brings in the words of the chosen language before any screen renders (docs/plans/arabic.md, part 2).
//
// The pages are built once, in English. In English this renders them as they are. In another language it leaves the built
// page alone until the words are here, then puts a fresh one in its place: nothing renders in English first, nothing runs
// twice, and no English text is compared with French. The built page is out of sight meanwhile (lib/language.ts).
import { Suspense, use, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { WAIT_ATTRIBUTE, directionOf, getStoredLanguage } from "../lib/language";
import { currentLanguage, loadWords } from "../lib/words";
import { askForPublished } from "../lib/publishedWords";
import { followTabTitle } from "../lib/tabTitle";

const NEVER = new Promise<never>(() => {});
function Hold(): ReactNode { return use(NEVER); }

const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect; // the server has nothing to paint

export default function LanguageGate({ children }: { children: ReactNode }) {
  const [language] = useState(getStoredLanguage); // "en" on the server
  const [ready, setReady] = useState(language === currentLanguage());

  useEffect(() => {
    if (ready) return;
    let live = true;
    const show = () => { if (live) setReady(true); };
    loadWords(language).then(show, show); // words that didn't arrive: the screens are in English
    return () => { live = false; };
  }, [language, ready]);

  // The owner's newer lines, for the next opening.
  useEffect(() => { if (ready && language !== "en") void askForPublished(language); }, [language, ready]);

  useEffect(() => { if (ready && currentLanguage() !== "en") return followTabTitle(); }, [ready]);

  useBeforePaint(() => {
    if (!ready) return;
    document.documentElement.lang = currentLanguage();
    document.documentElement.dir = directionOf(currentLanguage());
    document.documentElement.removeAttribute(WAIT_ATTRIBUTE);
  }, [ready]);

  return <Suspense key={ready ? "screens" : "waiting"}>{ready ? children : <Hold />}</Suspense>;
}
