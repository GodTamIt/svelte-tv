// SPDX-License-Identifier: BSD-2-Clause

import { afterEach, expect, it, vi } from "vitest";

const { startGallery } = vi.hoisted(() => ({ startGallery: vi.fn() }));
vi.mock("../../examples/gallery/src/main.js", () => ({ startGallery }));

afterEach(() => {
  vi.unstubAllGlobals();
});

async function boot(target: string, tizen?: unknown) {
  vi.resetModules();
  startGallery.mockReset().mockResolvedValue({ renderer: {} });
  vi.stubGlobal("__GALLERY_TARGET__", target);
  vi.stubGlobal("document", { getElementById: () => null });
  vi.stubGlobal("window", { addEventListener: vi.fn(), tizen });
  await import("../../examples/gallery/src/browser.js");
}

it("registers only supported Tizen playback keys before gallery startup, even if one is rejected", async () => {
  const registerKey = vi.fn((name: string) => {
    if (name === "MediaPlayPause") throw new Error("Key rejected");
  });
  const getSupportedKeys = () => ["MediaPlayPause", "VolumeUp", "ArrowLeft", "Enter", "Back", "MediaTrackNext"]
    .map((name) => ({ name }));

  await boot("tizen", { tvinputdevice: { getSupportedKeys, registerKey } });

  expect(registerKey.mock.calls).toEqual([["MediaPlayPause"], ["MediaTrackNext"]]);
  expect(registerKey.mock.invocationCallOrder[1]).toBeLessThan(startGallery.mock.invocationCallOrder[0]);
});

it("starts the Tizen gallery without access to the input device API", async () => {
  await boot("tizen");
  expect(startGallery).toHaveBeenCalledOnce();

  const getSupportedKeys = () => { throw new Error("API denied"); };
  const registerKey = vi.fn();
  await boot("tizen", { tvinputdevice: { getSupportedKeys, registerKey } });
  expect(startGallery).toHaveBeenCalledOnce();
  expect(registerKey).not.toHaveBeenCalled();
});

it("does not access the Tizen input device in another gallery target", async () => {
  const getSupportedKeys = vi.fn(() => [{ name: "MediaPlay" }]);
  const registerKey = vi.fn();
  await boot("webos", { tvinputdevice: { getSupportedKeys, registerKey } });
  expect(getSupportedKeys).not.toHaveBeenCalled();
  expect(registerKey).not.toHaveBeenCalled();
  expect(startGallery).toHaveBeenCalledOnce();
});
