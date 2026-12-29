/**
 * One phone running the app's own account and sync code (client/lib) against the real server app (startServer), with
 * its own two storages put in place before each thing it does. Its requests can be made to fail, or to arrive as an app
 * from before a change would have sent them.
 */
import { startServer, MemoryStorage } from "./twoDevices";
import { signIn, recoverAccount, getSession, restoreUnlockedSession } from "../../../client/lib/auth";
import { getActiveDek, getSyncToken, toB64, setStrongTokenRoundsForTests } from "../../../client/lib/crypto";
import { setBackupKdfIterationsForTests } from "../../../client/lib/backupKey";
import { pushToServer, mergeAndPush, recordMergeStored } from "../../../client/lib/syncService";
import { loadData, saveData, settingsEdited } from "../../../client/lib/localData";

/** What happens to a request on its way: `answer` sends it; not calling it is no connection. */
type Network = (path: string, body: Record<string, unknown>, answer: (body?: Record<string, unknown>) => Promise<Response>) => Promise<Response>;
export const offline: Network = async () => { throw new TypeError("Failed to fetch"); };
let network: Network | null = null;

export class Phone {
  local = new MemoryStorage();
  session = new MemoryStorage();
  network: Network | null = null;
  constructor(readonly email: string) {}
  use(): void {
    const g = globalThis as Record<string, unknown>;
    g.localStorage = this.local;
    g.sessionStorage = this.session;
    g.confirm = () => true;
    network = this.network;
  }
  async signIn(password: string) { this.use(); return signIn(this.email, password); }
  async recover(code: string, password: string) { this.use(); return recoverAccount(this.email, code, password); }
  async income(): Promise<number> { this.use(); return (await loadData(getSession()!.userId)).income; }
  /** A change made here, then Home's upload: push, and merge when the server has moved on. */
  async change(income: number) {
    this.use();
    const id = getSession()!.userId;
    const before = await loadData(id);
    const data = { ...before, income, ...settingsEdited(before, ["income"]) };
    await saveData(data, id);
    const r = await pushToServer(this.email, data);
    if (r.ok || !r.conflict) return r;
    const m = await mergeAndPush(this.email, data);
    if (!m.ok) return m;
    await saveData(m.mergedData, id);
    await recordMergeStored(id, m);
    return { ok: true as const };
  }
  /** The app closed and opened again with the fingerprint: only the data key and the first token come back. */
  reopenWithFingerprint(): boolean {
    this.use();
    const s = getSession()!;
    const saved = { userId: s.userId, email: s.email, dek: toB64(getActiveDek()!), syncToken: getSyncToken()! };
    this.session = new MemoryStorage();
    this.use();
    return restoreUnlockedSession(saved);
  }
  /** The phone's storage as it stands, to put back: the app closed before it stored anything more. */
  snapshot(): () => void {
    const copy = new MemoryStorage();
    for (let i = 0; i < this.local.length; i++) copy.setItem(this.local.key(i)!, this.local.getItem(this.local.key(i)!)!);
    return () => { this.local = copy; this.session = new MemoryStorage(); };
  }
}

export const must = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error("refused: " + (r as { error?: string }).error);
  return r as Extract<T, { ok: true }>;
};

/** The server, with each phone's network in front of it, and few rounds so sign-ins stay quick. */
export async function startPhones(): Promise<{ stop: () => Promise<void> }> {
  setBackupKdfIterationsForTests(1_000);
  setStrongTokenRoundsForTests(1_000);
  const server = await startServer();
  const plain = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const send = (body?: Record<string, unknown>) => plain(input, body ? { ...init, body: JSON.stringify(body) } : init);
    return network ? network(String(input), JSON.parse(String(init?.body ?? "{}")), send) : send();
  }) as typeof fetch;
  return {
    stop: async () => {
      globalThis.fetch = plain;
      network = null;
      setBackupKdfIterationsForTests(null);
      setStrongTokenRoundsForTests(null);
      await server.stop();
    },
  };
}
