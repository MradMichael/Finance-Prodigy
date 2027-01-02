"use client";

import { useState, useRef, useEffect, useId } from "react";
import type { Session } from "../../lib/auth";
import { useTheme } from "../../contexts/ThemeContext";
import { Signet } from "../EssaBrand";
import type { SyncStatus } from "../screens/shared";
import { syncStatusColor, syncStatusLongLabel } from "./SyncDot";
import { onward, t } from "../../lib/words";

export default function TopBar({ session, onProfile, onSignOut, syncStatus }: { session: Session; onProfile: () => void; onSignOut: () => void; syncStatus: SyncStatus }) {
  const T        = useTheme();
  const [menu, setMenu] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerId = useId();
  const menuId = useId();
  const initials = session.name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2);

  // Every dismissal path (Escape, outside click, choosing an item) should
  // return focus to the trigger — otherwise a keyboard user's focus drops
  // to <body> with no visual indication of where it went.
  function closeMenu() {
    setMenu(false);
    triggerRef.current?.focus();
  }

  // A11Y-02 (session 21): the menu-button pattern. Opening lands on the first
  // item; the arrow keys, Home and End move between items (wrapping); Escape
  // closes and returns to the button (above); leaving the menu by Tab, or any
  // other way, closes it, so it's never left open behind focus.
  const items = () => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  useEffect(() => { if (menu) items()[0]?.focus(); }, [menu]);
  function onMenuKeyDown(e: React.KeyboardEvent) {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    const to = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? list.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    list[(to + list.length) % list.length]?.focus();
  }

  return (
    <header
      className="flex items-center justify-between px-4 pt-[calc(0.625rem+env(safe-area-inset-top))] pb-2.5 flex-shrink-0 md:hidden"
      style={{ background: T.panel, borderBottom: `1px solid ${T.line}` }}
    >
      <div className="flex items-center gap-2">
        <Signet size={26} />
        <span className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>ESSA</span>
      </div>
      <div className="relative" onKeyDown={(e) => { if (e.key === "Escape") closeMenu(); }}>
        <button
          ref={triggerRef}
          onClick={() => setMenu((v) => !v)}
          id={triggerId}
          aria-haspopup="menu"
          aria-expanded={menu}
          aria-controls={menu ? menuId : undefined}
          // Session 53 (owner): the name starts with the initials the button shows (WCAG 2.5.3).
          aria-label={initials ? t("{initials}, account menu", { initials }) : t("Account menu")}
          className="flex items-center gap-2 rounded-xl px-2.5 py-1.5"
          style={{ background: T.panelSoft }}
        >
          <div className="relative flex-shrink-0">
            <div className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold"
              style={{ background: T.jade + "2A", color: T.jade }}>{initials}</div>
            {syncStatus !== "idle" && (
              <span
                className="absolute -bottom-0.5 -end-0.5 w-2 h-2 rounded-full border"
                style={{ background: syncStatusColor(syncStatus, T), borderColor: T.panel }}
              />
            )}
          </div>
          <span className="text-[10px]" style={{ color: T.mute }} aria-hidden="true">▾</span>
        </button>
        {menu && (
          <>
            <div className="fixed inset-0 z-10" onClick={closeMenu} />
            <div className="absolute end-0 top-full mt-2 w-48 rounded-2xl py-2 z-20 shadow-2xl"
              style={{ background: T.panel, border: `1px solid ${T.line}` }}>
              {syncStatus !== "idle" && (
                <p className="px-4 pb-2 mb-1 text-[10px] flex items-center gap-1.5" style={{ color: T.mute, borderBottom: `1px solid ${T.line}` }}>
                  <span
                    className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                    style={{ background: syncStatusColor(syncStatus, T) }}
                  />
                  {syncStatusLongLabel(syncStatus)}
                </p>
              )}
              <div
                ref={menuRef}
                id={menuId}
                role="menu"
                aria-labelledby={triggerId}
                onKeyDown={onMenuKeyDown}
                onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMenu(false); }}
              >
                <button role="menuitem" tabIndex={-1} onClick={() => { closeMenu(); onProfile(); }}
                  className="w-full text-start px-4 py-2.5 text-sm hover:opacity-80 flex gap-2" style={{ color: T.text }}>
                  <span>⚙</span> {t("Settings")}
                </button>
                <button role="menuitem" tabIndex={-1} onClick={() => { closeMenu(); onSignOut(); }}
                  className="w-full text-start px-4 py-2.5 text-sm flex gap-2" style={{ color: T.coral }}>
                  <span>{onward()}</span> {t("Sign out")}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
