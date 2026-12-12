"use client";
// App plan item 5 (2026-12-12): in the phone app, the screens wait until the ESSA keys the web view lost are put
// back from the app's own storage, and from then on every write is copied there (lib/appStorage.ts). Once per
// start. On the website this renders its children at once and does nothing else.
import { useEffect, useState } from "react";
import { isAppBuild } from "../lib/appTarget";
import { installAppStorageMirror, restoreAppStorage } from "../lib/appStorage";

let started: Promise<void> | null = null;
let done = false;
export function resetAppStorageGateForTests(): void { started = null; done = false; }

function start(): Promise<void> {
  if (!started) {
    installAppStorageMirror();
    started = restoreAppStorage().finally(() => { done = true; });
  }
  return started;
}

export default function AppStorageGate({ children }: { children: React.ReactNode }) {
  const app = isAppBuild();
  const [ready, setReady] = useState(!app || done);
  useEffect(() => {
    if (!app || ready) return;
    let live = true;
    void start().then(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, [app, ready]);
  return ready ? <>{children}</> : null;
}
