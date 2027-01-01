"use client";

import { useState, useEffect, useRef, useId } from "react";
import { flushSync } from "react-dom";
import type { Currency, PaymentMethod, StoredCard } from "../../lib/localData";
import { cardUnpicked, onlyCardId } from "../../lib/localData";
import { PAID_WITH } from "../../lib/paidWith";
import { useTheme } from "../../contexts/ThemeContext";
import { settleAmount, overLimit, limitLine, cutLine, withDecimalPoint, parseAmount, orZero } from "../../lib/amount";
import { plainDigits, plainNumber, typedPlain } from "../../lib/digits";
import { currencyMeta } from "../../lib/currencyBook";
import { inBox, symbolShown, withoutGroups } from "../../lib/figures";
import { t } from "../../lib/words";

export function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  const T = useTheme();
  return (
    <label htmlFor={htmlFor} className="block text-[10px] uppercase tracking-widest mb-1.5 font-medium" style={{ color: T.mute }}>
      {children}
    </label>
  );
}

export function FocusInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const T = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <input
      {...props}
      onFocus={(e) => { setFocused(true); props.onFocus?.(e); }}
      onBlur={(e)  => { setFocused(false);  props.onBlur?.(e);  }}
      className="w-full rounded-xl px-3 py-2.5 text-sm transition-all duration-150"
      style={{
        background: T.panelSoft,
        border: `1px solid ${focused ? T.jade : T.line}`,
        color: T.text,
        outline: "none",
        boxShadow: focused ? `0 0 0 3px ${T.jade}28` : "none",
        colorScheme: "dark",
        ...props.style,
      }}
    />
  );
}

// Comma-formatted money input — stores raw number string, displays with commas
/**
 * 2.4.78: `max` is REQUIRED, not optional, and that is the point. This
 * component backs 29 money fields; an optional bound would leave any site
 * that forgot it silently unbounded -- the exact shape that produced the
 * defect (a ceiling on `data.income` while `incomeTx` stayed open) and the
 * shape found three times on ProjectionsScreen alone, where a bound enforced
 * on some writers of shared state but not all is not a bound. Required means
 * a missed call site fails to compile rather than failing silently.
 *
 * Callers resolve it with moneyMaxFor(currency, lbpRate) -- this component is
 * currency-blind and cannot scale the ceiling itself.
 */
export function MoneyInput({
  value, onChange, placeholder, style, id, max, allowNegative = false, describedBy,
}: {
  value: string; onChange: (raw: string) => void; placeholder?: string; style?: React.CSSProperties; id?: string;
  /** TODO 152, PR B3a: the id of the lines that describe this box (an entry left out of the figure it's checked against). */
  describedBy?: string;
  /** Ceiling in this field's own currency. Enforced on blur, never mid-typing. */
  max: number;
  /** DI-02: a signed figure (a correction), one leading minus allowed; `max` bounds both directions. */
  allowNegative?: boolean;
}) {
  const T = useTheme();
  const [focused, setFocused] = useState(false);
  const focusTurn = useRef(0); // session 10, item 6: a blur before the swap cancels it
  // TODO 152, PR C (owner: M8): one line under the box when it's past its limit ("The most this box takes is ...") and once
  // it's cut ("Cut to ..., the most this box takes."), until the box changes. Always in place and empty otherwise, so a screen
  // reader hears it change (aria-live) and an empty one takes no room; the box is described by it while it says something.
  const lineId = useId();
  const [cutTo, setCutTo] = useState<string | null>(null);
  // What is typed while the box has focus, beside the figure it was read as. A comma may be a decimal mark or group
  // thousands, and only the whole text tells which ("1,0" on the way to "1,000"), so the typed text is kept and read again.
  const [draft, setDraft] = useState<{ text: string; read: string } | null>(null);
  const typedNow = draft !== null && draft.read === value ? draft.text : value;
  const over = overLimit(value, max, allowNegative);
  const line = over ? limitLine(max) : cutTo !== null && cutTo === value ? cutLine(Number(cutTo)) : "";
  const described = [describedBy, line ? lineId : null].filter(Boolean).join(" ") || undefined;

  function fmt(raw: string): string {
    if (!raw) return "";
    if (raw.startsWith("-")) return "-" + fmt(raw.slice(1));
    const [int, dec] = raw.split(".");
    return inBox(parseInt(int || "0"), dec);
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const typed = typedPlain(e.target, plainNumber).trimStart();
    const sign = allowNegative && typed.startsWith("-") ? "-" : "";
    const kept = typed.replace(/[^\d.,]/g, "");
    const raw = withDecimalPoint(kept).replace(/,/g, "");
    const parts = raw.split(".");
    const clean = parts[0] + (parts.length > 1 ? "." + parts.slice(1).join("") : "");
    setDraft({ text: sign + kept, read: sign + clean });
    setCutTo(null);
    onChange(sign + clean);
  }

  return (
    <div className="w-full">
    <input
      id={id}
      aria-describedby={described}
      type="text"
      inputMode="decimal"
      value={focused ? typedNow : fmt(value)}
      onChange={handleChange}
      // Session 10, item 6 (merged as built, session 11): replacing an input's value throws its
      // selection away. The swap to the bare figure was the re-render after
      // focus, so the select-all a browser makes on Tab (or a script's) was
      // lost, and typing appended to the old figure. Now the swap waits for
      // the end of the focusing task, once the browser has placed the
      // selection (Tab's select-all, a click's caret, select()), moves each
      // end to the same digit, and only then renders as focused, so the
      // re-render finds the bare figure already in place and leaves it.
      onFocus={(e) => {
        const input = e.currentTarget;
        const turn = ++focusTurn.current;
        queueMicrotask(() => {
          if (!input.isConnected || focusTurn.current !== turn) return;
          const shown = input.value;
          if (shown !== value) {
            const at = (pos: number | null) => (pos === null ? null : withoutGroups(shown.slice(0, pos)).length);
            const start = at(input.selectionStart), end = at(input.selectionEnd);
            input.value = value;
            if (start !== null && end !== null) input.setSelectionRange(start, end);
          }
          flushSync(() => setFocused(true));
        });
      }}
      // Clamped on blur, never per keystroke. 2.4.74 established that
      // bounding a controlled field on every keystroke breaks entry outright:
      // each prefix of a real figure fails the bound and the value snaps
      // back, so the field becomes untypable. Typing stays unobstructed here;
      // the finished value is corrected once, visibly, when the field is left.
      onBlur={() => {
        focusTurn.current++;
        setFocused(false);
        setDraft(null);
        const settled = settleAmount(value, max, allowNegative); // TODO 150: and cleared when it isn't a number
        if (settled !== value) {
          if (overLimit(value, max, allowNegative)) setCutTo(settled); // PR C: cut, and said
          onChange(settled);
        }
      }}
      // PR C (M9): while it's past its limit, Enter saves nothing (no form's submit, no handler above it) and cuts the box, as
      // Goals' Enter always did: the cut figure is seen, and said, before it's saved; Enter again goes on.
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !overLimit(value, max, allowNegative)) return;
        e.preventDefault(); e.stopPropagation();
        const settled = settleAmount(value, max, allowNegative);
        setCutTo(settled);
        onChange(settled);
      }}
      placeholder={placeholder}
      className="w-full rounded-xl px-3 py-2.5 text-sm transition-all duration-150"
      style={{
        background: T.panelSoft,
        border: `1px solid ${focused ? T.jade : T.line}`,
        color: T.text,
        outline: "none",
        boxShadow: focused ? `0 0 0 3px ${T.jade}28` : "none",
        colorScheme: "dark",
        ...style,
      }}
    />
    <p id={lineId} aria-live="polite" className={line ? "text-[10px] mt-1" : ""} style={line ? { color: T.mute } : undefined}>{line}</p>
    </div>
  );
}

/**
 * A plain number box (docs/plans/arabic.md, part 1): the salary, payday, the lira rate, a debt's APR and the like. A text box,
 * because type="number" follows the browser's language: it drops Arabic digits and, in most, a decimal mark that isn't its
 * own ("19٫9" became 199). No thousands commas and no limit of its own, so its screen reads and bounds the figure.
 *
 * `onChange` and `onLeave` get digits, at most one point and a leading minus ("" when there's no digit). What's typed shows
 * while the box has focus and stands for the same figure as `value`; a figure its screen changed (cut) shows at once. The
 * up and down keys step the figure within `min` and `max`, as they did. `ring`: the focus ring of FocusInput.
 */
export function NumberInput({
  value, onChange, onLeave, step, min, max, ring = false, ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur" | "onKeyDown" | "type" | "step" | "min" | "max"> & {
  value: string | number; onChange: (raw: string) => void; onLeave?: (raw: string) => void;
  step?: number; min?: number; max?: number; ring?: boolean;
}) {
  const [draft, setDraft] = useState<{ text: string; read: string } | null>(null);
  const shown = draft !== null && orZero(parseAmount(draft.read)) === orZero(parseAmount(String(value))) ? draft.text : String(value);

  function clean(typed: string): { text: string; read: string } {
    const sign = typed.trimStart().startsWith("-") ? "-" : "";
    const kept = typed.replace(/[^\d.,]/g, "");
    const [whole, ...rest] = withDecimalPoint(kept).split(".");
    return { text: sign + kept, read: sign + whole + (rest.length > 0 ? "." + rest.join("") : "") };
  }
  function take(next: { text: string; read: string }) {
    setDraft(next);
    onChange(next.read);
  }

  const box = {
    ...props, min, max, type: "text", value: shown,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => take(clean(typedPlain(e.target, plainNumber))),
    onBlur: (e: React.FocusEvent<HTMLInputElement>) => { setDraft(null); onLeave?.(clean(e.target.value).read); },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (!step || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      e.preventDefault();
      const stepped = orZero(parseAmount(shown)) + (e.key === "ArrowUp" ? step : -step);
      const figure = String(Number(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, stepped)).toFixed(4)));
      take({ text: figure, read: figure });
    },
  };
  return ring ? <FocusInput {...box} /> : <input {...box} />;
}

/**
 * TODO 152, PR C (M8): the line under a box that cuts without MoneyInput (Setup's income, Currency's rate, Projections' monthly
 * amount), in MoneyInput's look: always in place (aria-live) and empty, taking no room, when there's nothing to say. The box is
 * described by `id` while `text` says something.
 */
export function LimitLine({ id, text }: { id: string; text: string }) {
  const T = useTheme();
  return <p id={id} aria-live="polite" className={text ? "text-[11px] mt-1.5 px-1" : ""} style={text ? { color: T.mute } : undefined}>{text}</p>;
}

export function PrimaryBtn({ onClick, children, color, small, disabled }: {
  onClick: () => void; children: React.ReactNode; color?: string; small?: boolean; disabled?: boolean;
}) {
  const T = useTheme();
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`${small ? "px-3 py-1.5" : "w-full py-2.5"} rounded-xl text-sm font-semibold tracking-wide transition-all duration-150 hover:opacity-90 active:scale-95 disabled:opacity-40 disabled:pointer-events-none`}
      style={{ background: color ?? T.jade, color: T.ink }}
    >
      {children}
    </button>
  );
}

export function Section({
  title, icon, badge, children, defaultOpen = true, openSignal,
}: {
  title: string; icon: string; badge?: number; children: React.ReactNode; defaultOpen?: boolean;
  /** Opens the section each time this changes to a non-zero value (session 52: "Log again" fills a form that may be closed). */
  openSignal?: number;
}) {
  const T = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  // defaultOpen is only a true "default" for a few sections (static false/true);
  // for "This month" it's monthTx.length > 0, meant to track live content, not
  // just the mount-time snapshot. useState's initializer only reads it once, so
  // adding your first entry of the session (mounted at length 0, thus closed)
  // never auto-expanded the section that would show it -- the add looked like
  // it silently did nothing. Only react to false→true so a section the user
  // manually collapsed after content already existed doesn't get forced back
  // open on every unrelated re-render.
  useEffect(() => {
    if (defaultOpen) setOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultOpen]);
  useEffect(() => {
    if (openSignal) setOpen(true);
  }, [openSignal]);
  return (
    <div>
      <div style={{ height: 1, background: T.line }} />
      <button
        className="w-full flex items-center gap-2.5 py-3.5 text-start"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="text-base leading-none">{icon}</span>
        <span className="text-[10px] uppercase tracking-widest font-semibold flex-1" style={{ color: T.mute }}>
          {title}
        </span>
        {badge !== undefined && badge > 0 && (
          <span
            className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
            style={{ background: T.brass + "30", color: T.brass }}
          >
            {badge}
          </span>
        )}
        <span
          className="text-xs transition-transform duration-200"
          style={{ color: T.mute, transform: open ? "rotate(180deg)" : "rotate(0deg)", display: "inline-block" }}
        >
          ▾
        </span>
      </button>
      {open && <div className="pb-5 space-y-3">{children}</div>}
    </div>
  );
}

// 9-N phase 4a: `codes`, the ledger currencies to offer (ledgerCodes); USD and LBP when not given, labelled as always.
export function CurrencyToggle({ value, onChange, codes }: { value: Currency; onChange: (c: Currency) => void; codes?: readonly string[] }) {
  const T = useTheme();
  const list = (codes && codes.length ? codes : ["USD", "LBP"]) as Currency[];
  return (
    <div className="flex flex-wrap rounded-lg overflow-hidden" style={{ border: `1px solid ${T.line}` }}>
      {list.map((c, i) => (
        <button
          key={c}
          onClick={() => onChange(c)}
          aria-pressed={value === c}
          className="flex-1 py-2 text-xs font-semibold transition-all"
          style={{
            background: value === c ? T.jade + "25" : T.panelSoft,
            color: value === c ? T.jade : T.mute,
            borderInlineEnd: i < list.length - 1 ? `1px solid ${T.line}` : undefined,
          }}
        >
          {`${symbolShown(currencyMeta(c).symbol)} ${c}`}
        </button>
      ))}
    </div>
  );
}

/**
 * Custom DD/MM/YYYY date field — deliberately NOT a native
 * <input type="date">. Native pickers render in whatever locale the
 * browser resolves (MM/DD/YYYY on a US-locale system) and that can't be
 * reliably forced: the lang attribute works in some Chromium versions
 * but Firefox ignores it and follows the OS locale regardless. That
 * meant the picker could show "08/04/2026" right next to this app's own
 * DD/MM/YYYY displays showing "04/08/2026" for the exact same date —
 * looked like a bug even when it wasn't. This guarantees one format,
 * everywhere, in every browser, always.
 *
 * Three separate DD / MM / YYYY segments, not one auto-formatting text
 * field. A single field that rewrites its own value on every keystroke
 * (inserting "/" as you type) yanks the cursor to the end on every
 * render, so fixing a typo in the middle — or even just backspacing —
 * feels broken. Segments avoid that class of bug entirely: each one is
 * short enough that the cursor position is never ambiguous.
 */
/** Owner, 2026-12-09: under a date half-typed in an editor, while Save waits for it to be whole. */
export const finishDate = () => t("Finish the date to save.");

export function DateFieldDMY({
  value, onChange, style, id, allowEmpty = false, describedBy, onTyping, onUnfinished,
}: {
  value: string; // YYYY-MM-DD, or "" for empty
  onChange: (iso: string) => void;
  style?: React.CSSProperties;
  id?: string; // applied to the day segment — the field's first tab stop — so a paired <label htmlFor> at least lands somewhere in the group
  // Session 21: for a field where blank is a real choice (Profile's report
  // range: blank is all time). Once every box is empty it reports "". Without
  // it, clearing the boxes keeps the last whole date, as before.
  allowEmpty?: boolean;
  /** TODO 151: the ids of the lines that describe this field, on the day box (where its label points). */
  describedBy?: string;
  /**
   * TODO 151, PR 2 (owner, 2026-12-09): called as the person types in a box (a key, Backspace into the box before, a paste),
   * before the boxes make a whole date. An editor counts the field as touched from then, so a change from another device
   * doesn't replace a half-typed date. A value changed from outside isn't typing.
   */
  onTyping?: () => void;
  /**
   * TODO 151, PR 2 (owner, 2026-12-09): told whether the boxes hold a date not yet whole (something typed, not a whole date),
   * so an editor can keep Save off meanwhile; told false when the field leaves the screen. A field given it also says
   * "Finish the date to save." under the boxes while that's so (an announcement region, always in place, empty otherwise).
   */
  onUnfinished?: (unfinished: boolean) => void;
}) {
  const T = useTheme();
  const [focused, setFocused] = useState(false);
  // A11Y-05: which box has focus. The ring around the group says the field
  // has it; this marks the box itself (an inset underline), which nothing did.
  const [seg, setSeg] = useState<"d" | "m" | "y" | null>(null);
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");

  const dayRef = useRef<HTMLInputElement>(null);
  const monthRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  const nativeRef = useRef<HTMLInputElement>(null);

  const unfinished = !!(day || month || year) && !(day.length === 2 && month.length === 2 && year.length === 4);
  const reportRef = useRef(onUnfinished);
  useEffect(() => { reportRef.current = onUnfinished; });
  useEffect(() => { reportRef.current?.(unfinished); }, [unfinished]);
  useEffect(() => () => reportRef.current?.(false), []);
  const generatedId = useId();
  const finishId = `${id ?? generatedId}-unfinished`;
  const finish = onUnfinished && unfinished ? finishDate() : null;

  // Stay in sync if the value changes from outside (e.g. loading a record to edit).
  useEffect(() => {
    const [y, m, d] = value ? value.split("-") : ["", "", ""];
    setDay(d ?? "");
    setMonth(m ?? "");
    setYear(y ?? "");
  }, [value]);

  function commit(d: string, m: string, y: string) {
    if (d.length !== 2 || m.length !== 2 || y.length !== 4) return;
    const dd = parseInt(d, 10), mm = parseInt(m, 10), yy = parseInt(y, 10);
    // Day/month range alone lets through calendar-impossible dates like
    // Feb 31 or Apr 31 — new Date(yy, mm, 0) gives the target month's
    // actual last day (accounting for leap years).
    const daysInMonth = mm >= 1 && mm <= 12 ? new Date(yy, mm, 0).getDate() : 31;
    if (dd > daysInMonth) {
      // Same "clamp instead of silently reject" rule the day/month range
      // clamping above already follows — used to just skip onChange here,
      // leaving the day box showing e.g. "31" on an April date forever with
      // no feedback that nothing had actually been saved.
      const clamped = String(daysInMonth).padStart(2, "0");
      setDay(clamped);
      onChange(`${y}-${m}-${clamped}`);
      return;
    }
    if (dd < 1) {
      setDay("01");
      onChange(`${y}-${m}-01`);
      return;
    }
    onChange(`${y}-${m}-${d}`);
  }

  // Auto-advance once a segment is full, or as soon as no valid second
  // digit could follow (e.g. day "4" can only ever be "04"-"09", never
  // "4X", so there's no reason to make the user type a leading zero).
  // Day/month are also clamped to their max (e.g. "13" as a month becomes
  // "12") instead of silently accepting an out-of-range value that would
  // just never get committed — typing 13/13/2026 used to look accepted
  // with no feedback that nothing was actually saved.
  function makeHandler(maxLen: number, maxValue: number, setter: (v: string) => void, next?: React.RefObject<HTMLInputElement | null>) {
    return (e: React.ChangeEvent<HTMLInputElement>) => {
      onTyping?.();
      // Session 15 (owner): a full box that gets another digit starts over
      // from what was typed, as a native date field's segments do. The boxes
      // used to carry maxLength, so the browser refused that keystroke before
      // this handler saw it: typing over a prefilled date (today's, say) did
      // nothing at all. Anything else (a part-filled box, a paste) is as before.
      const raw = typedPlain(e.target, plainDigits).replace(/\D/g, "");
      const typed = plainDigits((e.nativeEvent as InputEvent).data ?? "").replace(/\D/g, "");
      let digits = (raw.length > maxLen && typed ? typed : raw).slice(0, maxLen);
      if (maxLen === 2 && digits.length === 2 && parseInt(digits, 10) > maxValue) {
        digits = String(maxValue).padStart(2, "0");
      }
      setter(digits);
      const [d, m, y] = setter === setDay ? [digits, month, year] : setter === setMonth ? [day, digits, year] : [day, month, digits];
      if (allowEmpty && !d && !m && !y) onChange("");
      else commit(d, m, y);

      const noSecondDigitPossible = maxLen === 2 && digits.length === 1 && parseInt(digits, 10) > Math.floor(maxValue / 10);
      if (next && (digits.length === maxLen || noSecondDigitPossible)) next.current?.focus();
    };
  }

  function handleBackspace(e: React.KeyboardEvent<HTMLInputElement>, current: string, prev?: React.RefObject<HTMLInputElement | null>, prevValue?: string, prevSetter?: (v: string) => void) {
    if (e.key === "Backspace" && current === "" && prev && prevSetter && prevValue !== undefined) {
      e.preventDefault();
      onTyping?.();
      const shortened = prevValue.slice(0, -1);
      prevSetter(shortened);
      prev.current?.focus();
      // Only the month's and the year's boxes get here, each already empty.
      if (allowEmpty && !year && !(prevSetter === setDay ? shortened : day) && !(prevSetter === setMonth ? shortened : month)) onChange("");
    }
  }

  function handlePasteIntoDay(e: React.ClipboardEvent<HTMLInputElement>) {
    const digits = plainDigits(e.clipboardData.getData("text")).replace(/\D/g, "");
    if (digits.length < 4) return; // too short to be a pasted date — let default paste happen
    e.preventDefault();
    onTyping?.();
    const d = digits.slice(0, 2), m = digits.slice(2, 4), y = digits.slice(4, 8);
    setDay(d); setMonth(m); setYear(y);
    commit(d, m, y);
    (y.length === 4 ? yearRef : m.length === 2 ? monthRef : dayRef).current?.focus();
  }

  // Session 20, item 2: each box fits its placeholder in the app's UI fonts
  // ("M" runs to about 0.9em: "MM" was clipped to "MN" at 1.6em), with no
  // padding to eat into that, and never shrinks in a narrow row.
  const segStyle: React.CSSProperties = {
    background: "transparent",
    border: "none",
    padding: 0,
    flexShrink: 0,
    color: T.text,
    outline: "none",
    textAlign: "center",
    colorScheme: "dark",
  };
  const segFocus = (which: "d" | "m" | "y"): React.CSSProperties => ({ boxShadow: seg === which ? `inset 0 -2px 0 ${T.jade}` : "none" });
  const segLeave = (which: "d" | "m" | "y") => setSeg((s) => (s === which ? null : s));

  // A hidden native date input, used purely as a calendar picker widget —
  // its own text display is never shown (that's what caused the original
  // locale-mismatch bug), only its value on change, which the DOM always
  // reports as YYYY-MM-DD regardless of locale.
  function openPicker() {
    const el = nativeRef.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
    }
  }

  return (
    <>
    <div
      className="dmy-field w-full rounded-xl px-3 py-2.5 flex items-center gap-1 text-sm tabular-nums transition-all duration-150"
      style={{
        position: "relative",
        background: T.panelSoft,
        border: `1px solid ${focused ? T.jade : T.line}`,
        boxShadow: focused ? `0 0 0 3px ${T.jade}28` : "none",
        ...style,
      }}
    >
      <input
        ref={nativeRef}
        type="date"
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        tabIndex={-1}
        aria-hidden="true"
        style={{ position: "absolute", width: 0, height: 0, opacity: 0, pointerEvents: "none" }}
      />
      <input
        id={id}
        aria-describedby={[describedBy, finish ? finishId : null].filter(Boolean).join(" ") || undefined}
        ref={dayRef}
        type="text"
        inputMode="numeric"
        value={day}
        onChange={makeHandler(2, 31, setDay, monthRef)}
        onPaste={handlePasteIntoDay}
        onFocus={() => { setFocused(true); setSeg("d"); }}
        onBlur={() => { segLeave("d"); setTimeout(() => { if (![dayRef, monthRef, yearRef].some((r) => r.current === document.activeElement)) setFocused(false); }, 0); }}
        placeholder={t("DD")}
        aria-label={id ? undefined : t("Day (DD)")} // with an id, its own label names it
        style={{ ...segStyle, ...segFocus("d"), width: "2em" }}
      />
      <span style={{ color: T.mute }}>/</span>
      <input
        ref={monthRef}
        type="text"
        inputMode="numeric"
        value={month}
        onChange={makeHandler(2, 12, setMonth, yearRef)}
        onKeyDown={(e) => handleBackspace(e, month, dayRef, day, setDay)}
        onFocus={() => { setFocused(true); setSeg("m"); }}
        onBlur={() => { segLeave("m"); setTimeout(() => { if (![dayRef, monthRef, yearRef].some((r) => r.current === document.activeElement)) setFocused(false); }, 0); }}
        placeholder={t("MM")}
        aria-label={t("Month (MM)")}
        style={{ ...segStyle, ...segFocus("m"), width: "2em" }}
      />
      <span style={{ color: T.mute }}>/</span>
      <input
        ref={yearRef}
        type="text"
        inputMode="numeric"
        value={year}
        onChange={makeHandler(4, 9999, setYear)}
        onKeyDown={(e) => handleBackspace(e, year, monthRef, month, setMonth)}
        onFocus={() => { setFocused(true); setSeg("y"); }}
        onBlur={() => { segLeave("y"); setTimeout(() => { if (![dayRef, monthRef, yearRef].some((r) => r.current === document.activeElement)) setFocused(false); }, 0); }}
        placeholder={t("YYYY")}
        aria-label={t("Year (YYYY)")}
        style={{ ...segStyle, ...segFocus("y"), width: "3em" }}
      />
      <button
        type="button"
        onClick={openPicker}
        aria-label={t("Pick date from calendar")}
        className="ms-auto text-sm leading-none glyph-hover"
        style={{ border: "none", cursor: "pointer", color: T.mute, padding: "2px 4px" }}
      >
        📅
      </button>
    </div>
    {onUnfinished && (
      <p id={finishId} aria-live="polite" className={finish ? "text-[11px] mt-1 px-1" : ""} style={finish ? { color: T.brass } : undefined}>{finish ?? ""}</p>
    )}
    </>
  );
}

export const PM_OPTIONS: { value: PaymentMethod; label: string; icon: string }[] = [
  { value: "cash",  get label() { return t("Cash"); },  icon: "💵" },
  { value: "card",  get label() { return t("Card"); },  icon: "💳" },
  { value: "other", get label() { return t("Other"); }, icon: "🔗" },
];

export const CARD_TYPES: StoredCard["type"][] = ["Visa", "Mastercard", "Amex", "Other"];
/** A card type as it's shown: the three names are the same in every language. */
export const cardTypeName = (type: StoredCard["type"]) => (type === "Other" ? t("Other") : type);

/**
 * Phase 2.6.4 -- shared payment-method-plus-card picker, extracted so the
 * debt-payment and goal-contribution forms don't become a fourth/fifth/
 * sixth near-identical copy of this block (already duplicated three times
 * across InputPanel.tsx's main entry form and its two edit-transaction
 * blocks -- those three are deliberately left alone here, migrating them
 * is a separate decision). Owns its own "add a card" panel state
 * internally (showAddCard/newCardType/newCardLast4) so two instances of
 * this component never share or leak that state the way a single
 * module-level flag would if reused across a per-debt-row or per-goal-row
 * form. `onSaveCard` is the one thing that stays with the caller -- it
 * already owns `financials.cards` and the `update()` call, this component
 * only asks it to persist a card and hands back either the created
 * StoredCard or null (same validation contract InputPanel.tsx's own
 * `saveCard` already has).
 */
/**
 * 2.4.40 -- extracted out of PaymentMethodPicker so a form that only needs
 * "which card" (not the full cash/card/other choice) can get the same
 * inline "+ New card" affordance instead of a 4th hand-rolled copy. Two
 * forms had this exact gap: "Track a new balance" showed a static "No
 * saved cards yet" message with no action, and the edit-transaction form's
 * card picker had no `else` branch at all when the list was empty.
 */
export function CardPicker({
  cardId, onCardIdChange, cards, onSaveCard,
}: {
  cardId: string | null;
  onCardIdChange: (id: string | null) => void;
  cards: StoredCard[];
  onSaveCard: (type: StoredCard["type"], last4: string) => StoredCard | null;
}) {
  const T = useTheme();
  const [showAddCard, setShowAddCard] = useState(false);
  const [newCardType, setNewCardType] = useState<StoredCard["type"]>("Visa");
  const [newCardLast4, setNewCardLast4] = useState("");

  function handleSaveCard() {
    const saved = onSaveCard(newCardType, newCardLast4);
    if (!saved) return;
    onCardIdChange(saved.id);
    setNewCardLast4("");
    setShowAddCard(false);
  }

  return (
    <div className="space-y-2">
      {cards.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {cards.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => { onCardIdChange(c.id); setShowAddCard(false); }}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-all"
              style={{
                background: cardId === c.id ? T.jade + "22" : T.panelSoft,
                border: `1px solid ${cardId === c.id ? T.jade : T.line}`,
                color: cardId === c.id ? T.jade : T.mute,
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
      {!showAddCard ? (
        <button
          type="button"
          onClick={() => { setShowAddCard(true); onCardIdChange(null); }}
          className="text-[11px] px-2.5 py-1.5 rounded-lg transition-all"
          style={{ background: T.panelSoft, color: T.brass, border: `1px solid ${T.line}` }}
        >
          {t("+ New card")}
        </button>
      ) : (
        <div className="rounded-xl p-3 space-y-2" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
          <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.brass }}>{t("Add card")}</p>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>{t("Type")}</Label>
              <select
                value={newCardType}
                onChange={(e) => setNewCardType(e.target.value as StoredCard["type"])}
                className="w-full rounded-xl px-3 py-2 text-xs"
                style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
              >
                {CARD_TYPES.map((type) => <option key={type} value={type}>{cardTypeName(type)}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="card-picker-new-last4">{t("Last 4 digits")}</Label>
              <FocusInput
                id="card-picker-new-last4"
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={newCardLast4}
                onChange={(e) => setNewCardLast4(typedPlain(e.target, plainDigits).replace(/\D/g, "").slice(0, 4))}
                placeholder="1234"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleSaveCard}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold transition-all hover:opacity-90"
              style={{ background: T.jade, color: T.ink }}
            >
              {t("Save & use")}
            </button>
            <button
              type="button"
              onClick={() => { setShowAddCard(false); onCardIdChange(onlyCardId(cards)); }}
              className="px-3 py-1.5 rounded-lg text-xs transition-all"
              style={{ color: T.mute }}
            >
              {t("Cancel")}
            </button>
          </div>
        </div>
      )}
      {cardUnpicked(cards, "card", cardId) && <p className="text-[11px] px-1" style={{ color: T.brass }}>{PAID_WITH.chooseCard}</p>}
    </div>
  );
}

export function PaymentMethodPicker({
  value, onChange, cardId, onCardIdChange, otherNote, onOtherNoteChange, cards, onSaveCard, label = t("Payment method"),
}: {
  /** CUR-06 (session 30): the exchange form's second picker is "Received into" (approved, merged in session 31). */
  label?: string;
  /** null: nothing chosen yet (a bill that doesn't say how it's paid). */
  value: PaymentMethod | null;
  onChange: (pm: PaymentMethod) => void;
  cardId: string | null;
  onCardIdChange: (id: string | null) => void;
  /** The "Who paid or how?" box, with "other". Left out, there's no box. */
  otherNote?: string;
  onOtherNoteChange?: (note: string) => void;
  cards: StoredCard[];
  onSaveCard: (type: StoredCard["type"], last4: string) => StoredCard | null;
}) {
  const T = useTheme();

  return (
    <div>
      <Label>{label}</Label>
      <div className="grid grid-cols-3 gap-2 mb-2">
        {PM_OPTIONS.map((p) => (
          <button
            key={p.value}
            type="button"
            onClick={() => { onChange(p.value); onCardIdChange(p.value === "card" ? onlyCardId(cards) : null); }}
            aria-pressed={value === p.value}
            className="flex flex-col items-center gap-1 py-2 rounded-xl text-xs font-medium transition-all"
            style={{
              background: value === p.value ? T.jade + "22" : T.panelSoft,
              border: `1px solid ${value === p.value ? T.jade : T.line}`,
              color: value === p.value ? T.jade : T.mute,
            }}
          >
            <span>{p.icon}</span>
            <span>{p.label}</span>
          </button>
        ))}
      </div>

      {value === "other" && onOtherNoteChange && (
        <div className="space-y-1.5">
          <FocusInput
            value={otherNote ?? ""}
            onChange={(e) => onOtherNoteChange(e.target.value)}
            placeholder={t("Who paid or how?")}
          />
          <p className="text-[10px] px-1" style={{ color: T.mute }}>
            {t("Still counted in your budget. You consumed the expense.")}
          </p>
        </div>
      )}

      {value === "card" && (
        <CardPicker cardId={cardId} onCardIdChange={onCardIdChange} cards={cards} onSaveCard={onSaveCard} />
      )}
    </div>
  );
}
