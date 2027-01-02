"use client";

// App plan item 3 (owner, 2026-12-12): Profile's switch for fingerprint or face unlock. Only in the phone app, and
// only where the phone has a fingerprint or face set up (canOfferDeviceUnlock is false on the website).
import { useEffect, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import { canOfferDeviceUnlock, deviceUnlockAccount, turnOnDeviceUnlock, forgetDeviceUnlock } from "../lib/deviceUnlock";
import { t } from "../lib/words";

export default function DeviceUnlockSetting({ userId }: { userId: string }) {
  const T = useTheme();
  const [can, setCan] = useState(false);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    canOfferDeviceUnlock().then((c) => {
      if (!live) return;
      setCan(c);
      setOn(deviceUnlockAccount()?.userId === userId);
    });
    return () => { live = false; };
  }, [userId]);

  if (!can) return null;

  async function toggle() {
    setBusy(true);
    if (on) forgetDeviceUnlock();
    else await turnOnDeviceUnlock();
    setOn(deviceUnlockAccount()?.userId === userId);
    setBusy(false);
  }

  return (
    <div className="rounded-2xl p-6 space-y-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>{t("Fingerprint unlock")}</h2>
          <p className="text-xs mt-1" style={{ color: T.mute }}>{t("Open ESSA with your fingerprint or face instead of your password.")}</p>
        </div>
        <span className="text-xs font-semibold" style={{ color: on ? T.jade : T.mute }}>{on ? t("On") : t("Off")}</span>
      </div>
      <button
        type="button" onClick={toggle} disabled={busy}
        className="w-full py-2.5 rounded-xl text-sm font-medium disabled:opacity-60"
        style={{ color: T.text, border: `1px solid ${T.line}`, minHeight: 44 }}
      >
        {on ? t("Turn off") : t("Turn on")}
      </button>
    </div>
  );
}
