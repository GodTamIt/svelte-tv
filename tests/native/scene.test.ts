// SPDX-License-Identifier: Apache-2.0

import { afterEach, expect, it, vi } from "vitest";
import type { RendererMainSettings } from "../../src/engine/index.js";
import { startNativeScene } from "../../build/gallery-native.js";

const scene = vi.hoisted(() => ({
  createRenderer: vi.fn((_settings: Partial<RendererMainSettings>, _target: string) => ({ renderer: {}, render: vi.fn(), destroy: vi.fn() })),
  loadFonts: vi.fn(),
}));

vi.mock("svelte-tv-native", () => ({
  Config: { fontSettings: {} },
  createRenderer: scene.createRenderer,
  loadFonts: scene.loadFonts,
  useFocusManager: () => () => {},
}));
vi.mock("../../examples/gallery/src/App.svelte", () => ({ default: () => {} }));

afterEach(() => vi.unstubAllGlobals());

it("uses the ready view as the render target without DOM insertion or CSS sizing", async () => {
  vi.stubGlobal("devicePixelRatio", 3);
  const style = { width: "100%", height: "100%" };
  const canvas = { width: 0, height: 0, style } as unknown as HTMLCanvasElement;
  await startNativeScene({ canvas, width: 1024, height: 450 });
  const [[options, target]] = scene.createRenderer.mock.calls;
  expect(target).toBe("");
  expect(options.canvas).toBe(canvas);
  const platform = new options.platform!();
  const settings = platform.resolveSettings({ ...options, numImageWorkers: 2, forceWebGL2: false });
  expect(settings).toMatchObject({
    forceWebGL2: true, numImageWorkers: 0,
    createImageBitmapSupport: "full", premultiplyAlphaHonored: true,
  });
  const width = settings.appWidth! * settings.deviceLogicalPixelRatio!;
  const height = settings.appHeight! * settings.deviceLogicalPixelRatio!;
  platform.sizeCanvas(canvas, width * settings.devicePhysicalPixelRatio!, height * settings.devicePhysicalPixelRatio!, width, height);
  expect(canvas).toMatchObject({ width: 1600, height: 900 });
  expect(style).toEqual({ width: "100%", height: "100%" });
  expect(scene.loadFonts).toHaveBeenCalledWith([expect.objectContaining({
    atlasUrl: "file:///app/fonts/Inter-400.msdf.png",
    atlasDataUrl: "file:///app/fonts/Inter-400.msdf.json",
  })]);
});
