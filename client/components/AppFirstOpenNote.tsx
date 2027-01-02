"use client";
// App plan item 8 (2026-12-12): the phone app keeps its own copy of the data, apart from ESSA in a browser. The first
// time an account opens in the app, this says so, what backup changes, and how to bring data over (Download my data
// in the browser, then Import from file on Profile, which the app already has). Dismissed once per account on this
// phone; the flag is an essa_ key, so it's kept in the app's own storage (item 5). Never shown on the website.
// Wording waits for the owner's approval.
import { useEffect, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import { isAppBuild } from "../lib/appTarget";
import { t } from "../lib/words";

export const APP_INTRO = {
  get title() { return t("This app keeps its own copy"); },
  get off() { return t("ESSA on this phone keeps its own copy of your data, apart from ESSA in your browser. To bring data over, use Download my data in the browser, then Import from file on Profile here. Turning on backup keeps a copy on ESSA's server."); },
  get on() { return t("ESSA on this phone keeps its own copy of your data. Backup is on, so your changes are copied to ESSA's server and you can restore them on another device."); },
  get profile() { return t("Open Profile"); },
  get done() { return t("Got it"); },
};

export const appIntroKey = (userId: string) => `essa_app_intro_seen_${userId}`;

export default function AppFirstOpenNote({ userId, backupOn, onOpenProfile }: {
  userId: string;
  backupOn: boolean;
  onOpenProfile: () => void;
}) {
  const T = useTheme();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!isAppBuild()) return;
    try { setShow(localStorage.getItem(appIntroKey(userId)) === null); } catch { setShow(false); }
  }, [userId]);
  if (!show) return null;

  const seen = () => {
    try { localStorage.setItem(appIntroKey(userId), new Date().toISOString()); } catch { /* shown again next time */ }
    setShow(false);
  };
  return (
    <section aria-labelledby="app-intro-title" className="rounded-2xl p-4" style={{ background: T.jade + "12", border: `1px solid ${T.jade}30` }}>
      <h2 id="app-intro-title" className="text-sm font-semibold mb-1" style={{ color: T.text }}>{APP_INTRO.title}</h2>
      <p className="text-sm mb-3" style={{ color: T.text }}>{backupOn ? APP_INTRO.on : APP_INTRO.off}</p>
      <div className="flex gap-2">
        <button type="button" onClick={() => { seen(); onOpenProfile(); }} className="text-xs font-semibold px-3 py-1.5 rounded-lg hover:opacity-90" style={{ background: T.jade, color: T.ink }}>{APP_INTRO.profile}</button>
        <button type="button" onClick={seen} className="text-xs px-2 py-1.5 rounded-lg" style={{ color: T.mute }}>{APP_INTRO.done}</button>
      </div>
    </section>
  );
}
