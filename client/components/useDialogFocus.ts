"use client";

import { useEffect, useRef, type RefObject } from "react";
import { raise, setTopDialog } from "./behindDialog";

const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]";

// The open dialogs, the topmost last. Only the topmost handles Tab: a confirm
// opened over a sheet would otherwise have its focus pulled back to the sheet.
// What is behind the topmost is blocked (behindDialog).
const stack: HTMLElement[] = [];

/** Whether this is the topmost open dialog. */
export function isTopDialog(dialog: HTMLElement | null): boolean {
  return dialog !== null && stack[stack.length - 1] === dialog;
}

/**
 * A11Y-02: a modal dialog (role="dialog", aria-modal) takes focus when it
 * opens, keeps Tab inside itself, and gives focus back to where it was when it
 * closes. `aria-modal` alone does none of this.
 *
 * Focus goes to the dialog itself (tabIndex -1), so a screen reader announces
 * it by its name and nothing in it is pressed by a stray Enter: the backup
 * prompt's first choice turns backup on. Tab then reaches its controls.
 *
 * U8 (session 32 review): with `onEscape`, Escape runs it while this dialog is the topmost -- the sheets
 * pass the same close their ✕ and Cancel run. Prompts that need a choice (the recovery code, the backup
 * choice, the recurring notice) pass none, and Escape leaves them open.
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, open = true, onEscape?: () => void): void {
  const escape = useRef(onEscape);
  useEffect(() => { escape.current = onEscape; });
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.hasAttribute("tabindex")) dialog.tabIndex = -1;
    raise(dialog, stack.length === 0);
    stack.push(dialog);
    setTopDialog(dialog); // before the focus: opened beside another one, it may have been blocked until now
    dialog.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && escape.current && dialog && stack[stack.length - 1] === dialog) { e.preventDefault(); escape.current(); return; }
      if (e.key !== "Tab" || !dialog || stack[stack.length - 1] !== dialog) return;
      const stops = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter((el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && !el.closest("[aria-hidden='true']"));
      if (stops.length === 0) { e.preventDefault(); return; }
      const first = stops[0], last = stops[stops.length - 1];
      const at = document.activeElement;
      if (!dialog.contains(at)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
      else if (e.shiftKey && (at === first || at === dialog)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const at = stack.lastIndexOf(dialog);
      if (at >= 0) stack.splice(at, 1);
      setTopDialog(stack[stack.length - 1] ?? null); // before the focus goes back: what is blocked can't take it
      if (before && before.isConnected) before.focus();
    };
  }, [ref, open]);
}
