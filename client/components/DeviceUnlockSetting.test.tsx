// App plan item 3: Profile's switch for fingerprint unlock, in the phone app only, for the signed-in account.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

const du = {
  canOffer: vi.fn(async () => true),
  account: vi.fn((): { userId: string; email: string } | null => null),
  turnOn: vi.fn(async () => ({ ok: true })),
  forget: vi.fn(),
};
vi.mock("../lib/deviceUnlock", async (orig) => ({
  DEVICE_UNLOCK: (await orig<typeof import("../lib/deviceUnlock")>()).DEVICE_UNLOCK,
  canOfferDeviceUnlock: () => du.canOffer(),
  deviceUnlockAccount: () => du.account(),
  turnOnDeviceUnlock: () => du.turnOn(),
  forgetDeviceUnlock: () => du.forget(),
}));

import DeviceUnlockSetting from "./DeviceUnlockSetting";
import { ThemeProvider } from "../contexts/ThemeContext";

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const show = () => render(<ThemeProvider><DeviceUnlockSetting userId="u1" /></ThemeProvider>);

beforeEach(() => { for (const f of Object.values(du)) f.mockClear(); du.canOffer.mockResolvedValue(true); du.account.mockReturnValue(null); });
afterEach(cleanup);

it("shows nothing where the phone can't (and on the website, where canOffer is always false)", async () => {
  du.canOffer.mockResolvedValue(false);
  const { container } = show();
  await settle();
  expect(container.textContent).toBe("");
});

it("off: Turn on saves it and then says it's on", async () => {
  show();
  await settle();
  expect(screen.getByText("Off")).toBeTruthy();
  du.account.mockReturnValue({ userId: "u1", email: "maya@example.test" });
  fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
  await settle();
  expect(du.turnOn).toHaveBeenCalledTimes(1);
  expect(screen.getByText("On")).toBeTruthy();
});

it("on for this account: Turn off forgets it", async () => {
  du.account.mockReturnValue({ userId: "u1", email: "maya@example.test" });
  show();
  await settle();
  du.account.mockReturnValue(null);
  fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
  await settle();
  expect(du.forget).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Off")).toBeTruthy();
});

it("on for another account on this phone counts as off here", async () => {
  du.account.mockReturnValue({ userId: "u2", email: "sam@example.test" });
  show();
  await settle();
  expect(screen.getByText("Off")).toBeTruthy();
});
