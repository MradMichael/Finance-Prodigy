// App plan item 5: in the app, nothing renders until the keys the web view lost are back (lib/appStorage.ts).
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, cleanup } from "@testing-library/react";

let finish: () => void = () => {};
const restore = vi.fn(() => new Promise<void>((r) => { finish = r; }));
const install = vi.fn(() => () => {});
vi.mock("../lib/appStorage", () => ({ restoreAppStorage: () => restore(), installAppStorageMirror: () => install() }));

import AppStorageGate, { resetAppStorageGateForTests } from "./AppStorageGate";

const saved = process.env.NEXT_PUBLIC_ESSA_TARGET;
beforeEach(() => { restore.mockClear(); install.mockClear(); resetAppStorageGateForTests(); });
afterEach(() => { cleanup(); if (saved === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = saved; });

it("in the app, shows the screens only once the app's storage has been read back, and keeps writes copied", async () => {
  process.env.NEXT_PUBLIC_ESSA_TARGET = "app";
  render(<AppStorageGate><p>Home</p></AppStorageGate>);
  expect(screen.queryByText("Home")).toBeNull();
  expect(install).toHaveBeenCalledTimes(1);
  expect(restore).toHaveBeenCalledTimes(1);
  await act(async () => { finish(); });
  expect(screen.getByText("Home")).toBeTruthy();
});

it("reads the app's storage back once per start, not on every remount", async () => {
  process.env.NEXT_PUBLIC_ESSA_TARGET = "app";
  const first = render(<AppStorageGate><p>Home</p></AppStorageGate>);
  await act(async () => { finish(); });
  first.unmount();
  render(<AppStorageGate><p>Home</p></AppStorageGate>);
  expect(screen.getByText("Home")).toBeTruthy();
  expect(restore).toHaveBeenCalledTimes(1);
  expect(install).toHaveBeenCalledTimes(1);
});

it("on the website, shows the screens at once and touches nothing", () => {
  delete process.env.NEXT_PUBLIC_ESSA_TARGET;
  render(<AppStorageGate><p>Home</p></AppStorageGate>);
  expect(screen.getByText("Home")).toBeTruthy();
  expect(restore).not.toHaveBeenCalled();
  expect(install).not.toHaveBeenCalled();
});
