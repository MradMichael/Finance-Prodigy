"use client";
// ESSA Test only (docs/plans/android-test-build.md): a line at the top of the screen when GitHub has a newer test file,
// with a link that opens it in the phone's browser, where Android offers the update. Asked when the app opens and when
// it comes back into view, at most every ten minutes. Wording for the owner to approve.
import { useEffect, useRef, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import { newerTestFile, testBuildNumber, type TestFile } from "../lib/testApp";
import { t } from "../lib/words";

const ASK_EVERY_MS = 10 * 60_000;

export default function TestAppNotice() {
  const T = useTheme();
  const [file, setFile] = useState<TestFile | null>(null);
  const askedAt = useRef<number | null>(null);

  useEffect(() => {
    if (testBuildNumber() === null) return;
    let live = true;
    const ask = () => {
      if (askedAt.current !== null && Date.now() - askedAt.current < ASK_EVERY_MS) return;
      askedAt.current = Date.now();
      void newerTestFile().then((f) => { if (live && f) setFile(f); });
    };
    const onVisible = () => { if (document.visibilityState === "visible") ask(); };
    ask();
    document.addEventListener("visibilitychange", onVisible);
    return () => { live = false; document.removeEventListener("visibilitychange", onVisible); };
  }, []);

  if (!file) return null;
  return (
    <div role="status" className="mx-4 mt-4 md:mx-10 rounded-2xl px-4 py-3 flex items-center gap-3" style={{ background: T.panel, border: `1px solid ${T.brass}60` }}>
      <p className="text-sm flex-1" style={{ color: T.text }}>{t("A newer ESSA Test is ready ({newest}). You have {yours}.", { newest: file.build, yours: testBuildNumber() ?? "" })}</p>
      <a href={file.url} className="text-xs font-semibold px-3 py-1.5 rounded-full flex-shrink-0 hover:opacity-90" style={{ background: T.jade, color: T.ink }}>{t("Download it")}</a>
    </div>
  );
}
