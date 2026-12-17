// Whether the "A new version of ESSA is ready" notice is up (components/UpdateNotice.tsx), so What's new waits for
// it and two notices never show at once.
let waiting = false;
const listeners = new Set<() => void>();

export function setUpdateWaiting(value: boolean): void {
  if (waiting === value) return;
  waiting = value;
  for (const fn of listeners) fn();
}
export function isUpdateWaiting(): boolean { return waiting; }
export function subscribeUpdateWaiting(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
