"use client";

import { useId, useState } from "react";
import { useTheme } from "../../contexts/ThemeContext";
import { t } from "../../lib/words";

export default function Field({
  label, type = "text", value, onChange, placeholder, autoComplete, inputMode,
}: {
  label: string; type?: string; value: string;
  onChange: (v: string) => void; placeholder?: string; autoComplete?: string;
  /** The keyboard a phone shows, e.g. "numeric" for a code. */
  inputMode?: "numeric";
}) {
  const T = useTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === "password";
  // Item 3c (owner, session 25; WCAG 2.2 AA 1.3.1, 4.1.2): the label names its input, for a screen reader and a click.
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-[11px] uppercase tracking-widest mb-1.5 font-medium" style={{ color: T.mute }}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={isPassword && revealed ? "text" : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          inputMode={inputMode}
          // type="password" is exempt from mobile autocapitalize/autocorrect
          // by default, but flipping to type="text" for the reveal toggle
          // below loses that exemption — a phone keyboard would then be
          // free to capitalize the first character or autocorrect a word
          // mid-password, silently submitting a different string than what
          // was typed. Applies to every field here, not just password, since
          // none of email/name/amount should ever be autocorrected either.
          dir={isPassword ? "ltr" : undefined} // shown or not, and beside its Show button (docs/plans/arabic.md, part 2)
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          className="w-full rounded-xl px-4 py-3 text-sm transition-all duration-150"
          style={{
            background: T.panelSoft,
            border: `1px solid ${focused ? T.jade : T.line}`,
            color: T.text,
            outline: "none",
            boxShadow: focused ? `0 0 0 3px ${T.jade}28` : "none",
            colorScheme: "dark",
            paddingRight: isPassword ? 52 : undefined,
          }}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            aria-label={revealed ? t("Hide password") : t("Show password")}
            // A11Y-06 (session 22, WCAG 2.2 AA 2.5.8): at least 24 by 24, padded, still inside the field's 52px.
            className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-semibold uppercase tracking-wide transition-opacity inline-flex items-center justify-center rounded-md"
            style={{ color: T.mute, minWidth: 44, minHeight: 44, padding: "4px 6px" }}
          >
            {revealed ? t("Hide") : t("Show")}
          </button>
        )}
      </div>
    </div>
  );
}
