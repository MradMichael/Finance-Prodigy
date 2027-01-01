// The browser tab's title in the language on the screen (docs/plans/arabic.md, part 8). The pages are built once, in
// English, title included; this puts the picked language's in its place, on opening and each time another page sets its own.
import { t } from "./words";

/** Each page's title as its layout has it (the layout.tsx beside it), in the language on the screen. Admin is in English. */
const TITLES: Record<string, () => string> = {
  "ESSA: Earn Spend Save Achieve": () => t("ESSA: Earn Spend Save Achieve"),
  "About · ESSA": () => t("About · ESSA"),
  "Profile · ESSA": () => t("Profile · ESSA"),
  "Sign in · ESSA": () => t("Sign in · ESSA"),
  "Create your account · ESSA": () => t("Create your account · ESSA"),
  "Recover your account · ESSA": () => t("Recover your account · ESSA"),
  "Security · ESSA": () => t("Security · ESSA"),
  "Privacy Policy · ESSA": () => t("Privacy Policy · ESSA"),
  "Terms of Service · ESSA": () => t("Terms of Service · ESSA"),
  "Delete your account · ESSA": () => t("Delete your account · ESSA"),
};

export function tabTitle(english: string): string { return TITLES[english]?.() ?? english; }

/** Keeps the title in the picked language until the answer is called. */
export function followTabTitle(): () => void {
  const put = () => {
    const title = tabTitle(document.title);
    if (title !== document.title) document.title = title;
  };
  put();
  const watch = new MutationObserver(put);
  watch.observe(document.head, { childList: true, subtree: true, characterData: true });
  return () => watch.disconnect();
}
