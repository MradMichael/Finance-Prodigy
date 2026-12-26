// "Generate new recovery code" reads this device's data first. When that can't be read it says so and changes nothing,
// here or on the server (docs/plans/unreadable-data.md).
import { it, expect, vi, afterEach } from "vitest";
import { signUp, signIn, regenerateRecoveryCode } from "./auth";
import { DEFAULT_DATA } from "./localData";
import { encryptJSON } from "./crypto";

afterEach(() => { vi.unstubAllGlobals(); });

it("data that can't be read: a plain refusal, no request, nothing changed", async () => {
  localStorage.clear(); sessionStorage.clear();
  const reg = await signUp("quartz@example.test", "Quartz Runner", "password12345");
  if (!reg.ok) throw new Error("setup: " + reg.error);
  const s = await signIn("quartz@example.test", "password12345");
  if (!s.ok) throw new Error("setup: sign-in");
  const { userId } = s.session;
  localStorage.setItem(`essa_data_${userId}`, await encryptJSON(JSON.stringify({ ...DEFAULT_DATA, transactions: [null] })));
  const before = localStorage.getItem("essa_users_v1");
  const fetchFake = vi.fn();
  vi.stubGlobal("fetch", fetchFake);
  expect(await regenerateRecoveryCode(userId)).toEqual({ ok: false, error: "ESSA couldn't open the data saved in this browser." });
  expect(fetchFake).not.toHaveBeenCalled();
  expect(localStorage.getItem("essa_users_v1")).toBe(before);
}, 30_000);
