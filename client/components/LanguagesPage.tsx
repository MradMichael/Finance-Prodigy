"use client";
// Every line ESSA says in French and Arabic, and a way to change one (docs/plans/arabic.md, part 3b). A change is kept on this
// device alone (lib/ownWords.ts) and can be copied, to go into the next version. In English, like the rest of the admin page.
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ensureFirstUserIsAdmin, getSession, isAdmin } from "../lib/auth";
import { afterAppStorage } from "../lib/appStorage";
import { directionOf, setStoredLanguage, showLanguagesHere, type Language } from "../lib/language";
import { changesAsText, formsOf, keepOwnWords, muchLonger, readOwnWords, sameLine, sampleOf, usable, wrongIn, type Line, type OwnWords, type Spoken } from "../lib/ownWords";
import { currentLanguage, loadWords, type Words } from "../lib/words";
import { useTheme } from "../contexts/ThemeContext";

const SERIF: React.CSSProperties = { fontFamily: "Spectral, Georgia, serif" };
const NAMES: Record<Spoken, string> = { fr: "French", ar: "Arabic" };
const SPOKEN = ["fr", "ar"] as const;
/** What each form of a counted line is for. */
const FORMS: Record<Spoken, Record<string, string>> = {
  fr: { one: "For 0 or 1", other: "For 2 or more" },
  ar: { one: "For 1", two: "For 2", few: "For 3 to 10", many: "For 11 to 99", other: "For 0, 100 and more" },
};
const AT_ONCE = 40;

type All = Record<Spoken, Words>;
interface Row { english: string; place: string }

/** Small and capital letters, accents, Arabic vowel marks and kinds of apostrophe don't matter to a search. */
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f\u064b-\u0652]/g, "").replace(/[’‘]/g, "'").toLowerCase();
const textOf = (line: Line) => formsOf(line).map(([, text]) => text).join("\n");

export default function LanguagesPage({ go = (to: string) => window.location.assign(to) }: { go?: (to: string) => void }) {
  const router = useRouter();
  const T = useTheme();
  const [all, setAll] = useState<All | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [places, setPlaces] = useState<string[]>([]);
  const [own, setOwn] = useState<OwnWords>({ fr: {}, ar: {} });
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  const [most, setMost] = useState(AT_ONCE);
  const [editing, setEditing] = useState<{ english: string; language: Spoken } | null>(null);
  const [said, setSaid] = useState("");
  const [copyText, setCopyText] = useState<string | null>(null);

  useEffect(() => {
    const s = getSession();
    ensureFirstUserIsAdmin();
    if (!s || !isAdmin(s.userId)) { router.replace("/"); return; }
    let live = true;
    void Promise.all([import("../lib/words/fr"), import("../lib/words/ar"), import("../lib/words/places")]).then(([{ FR }, { AR }, { PLACES }]) => {
      if (!live) return;
      const from = PLACES.flatMap(([name, n]) => Array.from({ length: n }, () => name));
      setRows(Object.keys(FR).map((english, i) => ({ english, place: from[i] ?? "" })));
      setPlaces(PLACES.map(([name]) => name));
      setOwn(readOwnWords());
      setAll({ fr: FR, ar: AR });
    }, () => { if (live) setSaid("The lines couldn't be loaded. Check the connection, then open this page again."); });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = useMemo(() => {
    if (!all) return [];
    const q = plain(query.trim());
    return rows.filter(({ english, place: at }) => {
      if (place && at !== place) return false;
      if (changedOnly && !SPOKEN.some((l) => own[l][english] !== undefined)) return false;
      return q === "" || [english, ...SPOKEN.flatMap((l) => [textOf(all[l][english]), textOf(own[l][english] ?? "")])].some((s) => plain(s).includes(q));
    });
  }, [all, rows, own, query, place, changedOnly]);

  if (!all) return said ? <p role="alert" className="p-6 text-sm" style={{ color: T.mute }}>{said}</p> : null;

  function keep(next: OwnWords, done: string) {
    if (!keepOwnWords(next)) { setSaid("This device has no room to keep the change."); return false; }
    setOwn(next);
    setSaid(done);
    setCopyText(null);
    if (currentLanguage() !== "en") void loadWords(currentLanguage());
    return true;
  }
  const without = (language: Spoken, english: string): OwnWords => {
    const { [english]: _gone, ...rest } = own[language];
    return { ...own, [language]: rest };
  };
  const save = (language: Spoken, english: string, line: Line) => {
    const original = all[language][english];
    const ok = sameLine(line, original)
      ? keep(without(language, english), "That's the original, so nothing is changed.")
      : keep({ ...own, [language]: { ...own[language], [english]: line } }, "Changed on this device.");
    if (ok) setEditing(null);
  };
  function openIn(language: Language) {
    if ((language === "en" || showLanguagesHere()) && setStoredLanguage(language)) afterAppStorage(() => go("/"));
    else setSaid("This device wouldn't keep the choice.");
  }
  async function copy() {
    const text = changesAsText(own, all!);
    try { await navigator.clipboard.writeText(text); setSaid("Copied. Paste it where you want to send it."); setCopyText(null); }
    catch { setCopyText(text); setSaid("Select the text below and copy it."); }
  }

  const unused = SPOKEN.flatMap((language) => Object.entries(own[language]).filter(([english, line]) => !usable(english, all[language][english], line)).map(([english, line]) => ({ language, english, line })));
  const changed = SPOKEN.reduce((n, l) => n + Object.keys(own[l]).length, 0) - unused.length;
  const field = { background: T.panel, border: `1px solid ${T.line}`, color: T.text };
  const quiet = { background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text };

  return (
    <div dir="ltr" lang="en" className="min-h-screen" style={{ background: T.ink }}>
      <main className="max-w-3xl mx-auto px-4 py-8 space-y-5">
        <div>
          <button type="button" onClick={() => router.push("/admin")} className="text-sm py-1.5" style={{ color: T.mute }}>← Admin panel</button>
          <h1 className="text-3xl mt-1" style={{ ...SERIF, color: T.text }}>Languages</h1>
          <p className="text-sm mt-2" style={{ color: T.mute }}>
            Every line ESSA has in French and Arabic so far. A change you make here shows on this device only. Copy your changes to send them on, and they go out to everyone with the next version.
          </p>
        </div>

        <section aria-label="See it in ESSA" className="rounded-2xl p-4 space-y-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <p className="text-xs" style={{ color: T.mute }}>See it in ESSA on this device. You can change back here, or in Profile under Language.</p>
          <div className="flex flex-wrap gap-2">
            {([["fr", "Open in French"], ["ar", "Open in Arabic"], ["en", "Open in English"]] as const).map(([language, label]) => (
              <button key={language} type="button" onClick={() => openIn(language)} className="px-3 py-2 rounded-xl text-xs font-semibold" style={quiet}>{label}</button>
            ))}
          </div>
        </section>

        <section aria-label="Your changes" className="rounded-2xl p-4 space-y-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm" style={{ color: T.text }}>{changed === 0 ? "You haven't changed a line yet." : changed === 1 ? "You changed 1 line." : `You changed ${changed} lines.`}</p>
            {changed > 0 && <button type="button" onClick={() => void copy()} className="px-3 py-2 rounded-xl text-xs font-semibold" style={{ background: T.jade, color: T.ink }}>Copy my changes</button>}
          </div>
          <p role="status" className={said ? "text-xs" : "sr-only"} style={{ color: T.mute }}>{said}</p>
          {copyText !== null && <textarea readOnly aria-label="Your changes, to copy" rows={6} value={copyText} onFocus={(e) => e.target.select()} className="w-full rounded-xl px-3 py-2 text-xs" style={field} />}
          {unused.map(({ language, english, line }) => (
            <div key={`${language} ${english}`} className="rounded-xl p-3 space-y-1.5" style={{ border: `1px solid ${T.brass}60` }}>
              <p className="text-xs" style={{ color: T.brass }}>Not used any more: ESSA&apos;s own line changed after you wrote this.</p>
              <p className="text-xs" style={{ color: T.mute }}>{english}</p>
              <p className="text-sm" lang={language} dir={directionOf(language)} style={{ color: T.text }}>{textOf(line)}</p>
              <button type="button" onClick={() => keep(without(language, english), "Removed.")} aria-label={`Remove the ${NAMES[language]} for ${english}`} className="text-xs px-2.5 py-1.5 rounded-lg" style={quiet}>Remove</button>
            </div>
          ))}
        </section>

        <div className="space-y-2">
          <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setMost(AT_ONCE); }} aria-label="Search the lines" placeholder="Search in any of the three languages" dir="auto"
            className="w-full px-3 py-2.5 rounded-xl text-sm" style={field} />
          <div className="flex flex-wrap items-center gap-3">
            <select value={place} onChange={(e) => { setPlace(e.target.value); setMost(AT_ONCE); }} aria-label="Where the line shows" className="px-3 py-2 rounded-xl text-sm max-w-full" style={field}>
              <option value="">Everywhere</option>
              {places.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <label className="flex items-center gap-2 text-sm" style={{ color: T.text }}>
              <input type="checkbox" checked={changedOnly} onChange={(e) => { setChangedOnly(e.target.checked); setMost(AT_ONCE); }} /> Only the lines I changed
            </label>
            <span role="status" className="text-xs" style={{ color: T.mute }}>{shown.length === 1 ? "1 line" : `${shown.length} lines`}</span>
          </div>
        </div>

        <ul aria-label="Lines" className="space-y-3">
          {shown.slice(0, most).map(({ english, place: at }) => (
            <li key={english} className="rounded-2xl p-4 space-y-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
              <div>
                <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>{at}</p>
                <p className="text-sm mt-1" style={{ color: T.text }}>{english}</p>
              </div>
              {SPOKEN.map((language) => editing?.english === english && editing.language === language
                ? <Editor key={language} language={language} english={english} original={all[language][english]} start={own[language][english] ?? all[language][english]} onSave={(line) => save(language, english, line)} onCancel={() => setEditing(null)} />
                : (
                  <div key={language} className="flex items-start gap-3" style={{ borderTop: `1px solid ${T.line}`, paddingTop: 10 }}>
                    <div className="flex-1 min-w-0">
                      <p className="text-[10px]" style={{ color: own[language][english] !== undefined ? T.brass : T.mute }}>{NAMES[language]}{own[language][english] !== undefined && " · changed by you"}</p>
                      <Shown language={language} line={own[language][english] ?? all[language][english]} />
                      {own[language][english] !== undefined && (
                        <button type="button" onClick={() => keep(without(language, english), "Back to the original.")} aria-label={`Back to the original ${NAMES[language]} for ${english}`} className="text-[11px] underline mt-1" style={{ color: T.mute }}>Back to the original</button>
                      )}
                    </div>
                    <button type="button" onClick={() => { setEditing({ english, language }); setSaid(""); }} aria-label={`Change the ${NAMES[language]} for ${english}`} className="text-xs px-2.5 py-1.5 rounded-lg flex-shrink-0" style={quiet}>Change</button>
                  </div>
                ))}
            </li>
          ))}
        </ul>
        {shown.length === 0 && <p className="text-sm text-center py-8" style={{ color: T.mute }}>No line matches.</p>}
        {shown.length > most && <button type="button" onClick={() => setMost(most + AT_ONCE)} className="w-full py-3 rounded-xl text-sm" style={quiet}>Show more</button>}
      </main>
    </div>
  );
}

function Shown({ language, line }: { language: Spoken; line: Line }) {
  const T = useTheme();
  return (
    <div lang={language} dir={directionOf(language)} className="text-sm space-y-0.5" style={{ color: T.text }}>
      {formsOf(line).map(([form, text]) => <p key={form}>{text}</p>)}
    </div>
  );
}

function Editor({ language, english, original, start, onSave, onCancel }: {
  language: Spoken; english: string; original: Line; start: Line; onSave: (line: Line) => void; onCancel: () => void;
}) {
  const T = useTheme();
  const was = new Map(formsOf(original));
  const [texts, setTexts] = useState(() => { const from = new Map(formsOf(start)); return formsOf(original).map(([form, text]) => [form, from.get(form) ?? text] as [string, string]); });
  const wrong = texts.map(([form, text]) => wrongIn(english, form, was.get(form)!, text));
  const name = (form: string) => (form ? `${NAMES[language]}, ${FORMS[language][form] ?? form}` : NAMES[language]);
  const sign = (form: string) => `line-${language}-${form || "text"}`;
  return (
    <div className="space-y-3 rounded-xl p-3" style={{ background: T.ink, border: `1px solid ${T.brass}` }}>
      {texts.map(([form, text], i) => (
        <div key={form} className="space-y-1">
          <label htmlFor={sign(form)} className="block text-[11px]" style={{ color: T.mute }}>{name(form)}</label>
          <textarea id={sign(form)} lang={language} dir={directionOf(language)} rows={Math.min(6, 1 + Math.ceil(text.length / 45))} value={text} aria-invalid={wrong[i].length > 0} aria-describedby={`${sign(form)}-note`}
            onChange={(e) => setTexts(texts.map((pair, j) => (j === i ? [form, e.target.value] : pair)))}
            className="w-full rounded-xl px-3 py-2 text-sm" style={{ background: T.panel, border: `1px solid ${wrong[i].length ? T.coral : T.line}`, color: T.text }} />
          <div id={`${sign(form)}-note`} className="text-[11px] space-y-0.5">
            {wrong[i].map((w) => <p key={w} style={{ color: T.coral }}>{w}</p>)}
            {wrong[i].length === 0 && muchLonger(was.get(form)!, text) && <p style={{ color: T.brass }}>Much longer than the original, so it may not fit on a phone.</p>}
            {wrong[i].length === 0 && /\{/.test(text) && <p style={{ color: T.mute }}>It reads like: <bdi lang={language}>{sampleOf(language, form, text)}</bdi></p>}
          </div>
        </div>
      ))}
      <div className="flex gap-2">
        <button type="button" disabled={wrong.some((w) => w.length > 0)} onClick={() => onSave(typeof original === "string" ? texts[0][1].trim() : Object.fromEntries(texts.map(([form, text]) => [form, text.trim()])) as Line)}
          className="px-3 py-2 rounded-xl text-xs font-semibold disabled:opacity-40" style={{ background: T.jade, color: T.ink }}>Save on this device</button>
        <button type="button" onClick={onCancel} className="px-3 py-2 rounded-xl text-xs" style={quietOf(T)}>Cancel</button>
      </div>
    </div>
  );
}
const quietOf = (T: ReturnType<typeof useTheme>) => ({ background: "transparent", border: `1px solid ${T.line}`, color: T.mute });
