// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from "vitest";
import { RendererCore } from "../../src/engine/index.js";
import { I_SOURCE_TEXTURE, I_STRIDE, I_TEXTURE } from "../../src/engine/core/nodes/NodeLayout.js";
import { AtlasPages } from "../../src/engine/core/textures/AtlasPages.js";
import { Loader } from "../../src/engine/core/textures/Loader.js";
import { GRACE_PERIOD, MemoryManager } from "../../src/engine/core/textures/MemoryManager.js";
import { TX_DECODED } from "../../src/engine/core/textures/TextureStore.js";
import { Uploader } from "../../src/engine/core/textures/Uploader.js";
import type { Platform } from "../../src/engine/platform/Platform.js";
import { defineVector, VectorOp } from "../../src/vector.js";

const mark = defineVector({
  viewBox: [0, 0, 24, 24],
  paths: [{ commands: [VectorOp.Move, 0, 0, VectorOp.Line, 24, 0, VectorOp.Line, 24, 24, VectorOp.Close],
    rule: "nonzero", opacity: 1, fill: null }],
});

const wideMark = defineVector({ viewBox: [0, 0, 48, 24], paths: mark.paths });
const PAGE_BYTES = 512 * 512 * 4;

function scene(criticalThreshold = 0) {
  const renderer = new RendererCore({ deviceLogicalPixelRatio: 0.9, devicePhysicalPixelRatio: 2 });
  const { textures, stream, ops, root } = renderer;
  const sink = {
    maxTextureSize: 512,
    createPage: vi.fn(),
    uploadSubImage: vi.fn(),
    uploadTexture: vi.fn(),
    uploadCompressed: vi.fn(),
    deleteTexture: vi.fn(),
  };
  textures.sink = sink;
  const loader = new Loader({} as Platform, textures, {
    numImageWorkers: 0, imageDecodeConcurrency: 1, createImageBitmapSupport: "basic",
    premultiplyAlphaHonored: false, pixelRatio: 1.8,
  });
  const atlas = new AtlasPages(textures, sink, 512, false);
  const memory = new MemoryManager(textures, renderer.events, renderer, {
    criticalThreshold, targetThresholdLevel: 1, baselineMemoryAllocation: 0,
    cleanupInterval: 0, debugLogging: false, doNotExceedCriticalThreshold: true,
  });
  memory.atlas = atlas;
  const uploader = new Uploader(textures, sink, () => 0, () => {}, memory, atlas);
  const sizes = () => sink.uploadSubImage.mock.calls.map(([, , , , w, h]) => [w, h]);
  const upload = () => { loader.dispatch(); uploader.run(false, Infinity); };
  return { renderer, textures, sizes, loader, root, atlas, stream, ops, upload, memory };
}

it("shares a device-size raster and swaps a resized node only after the new upload", () => {
  const { renderer, root, upload, sizes, stream, ops, atlas, textures, loader } = scene();
  const a = renderer.createNode({ parent: root, vector: mark, w: 24, h: 24, x: 10 });
  const b = renderer.createNode({ parent: root, vector: mark, w: 24, h: 24, x: 42 });
  renderer.update();
  upload();
  renderer.update();
  expect(sizes()).toEqual([[43, 43]]);
  expect(stream.quadCount).toBe(2);
  expect(ops.length).toBe(1);
  const old = Array.from(stream.f32.slice(2, 4));

  a.w = 28;
  renderer.update();
  expect(stream.quadCount).toBe(2);
  expect(Array.from(stream.f32.slice(2, 4))).toEqual(old);
  upload();
  renderer.update();
  expect(sizes()).toEqual([[43, 43], [50, 43]]);
  expect(stream.quadCount).toBe(2);
  expect(Array.from(stream.f32.slice(2, 4))).not.toEqual(old);
  expect(ops.length).toBe(1);

  a.destroy();
  upload();
  expect(textures.cache.size).toBe(1);
  b.destroy();
  upload();
  expect(textures.cache.size).toBe(0);
  expect(atlas.pages).toEqual([]);
  loader.destroy();
});

it("keeps the previous raster while a same-vector upload is held for memory", () => {
  const { renderer, root, upload, sizes, textures, memory, stream, ops, loader } = scene(PAGE_BYTES + 2);
  const node = renderer.createNode({ parent: root, vector: mark, w: 24, h: 24, placeholderColor: 0xff0000ff });
  const image = renderer.createTexture("ImageTexture", { src: "blocker.png" });
  const blocker = renderer.createNode({ parent: root, w: 10, h: 10, texture: image });
  renderer.update();
  expect(textures.nextQueued()).toBe(image.id);
  textures.decoded(image.id, new Uint8Array(4), 1, 1, false);
  upload();
  renderer.update();
  expect(memory.blocked).toBe(true);
  const offset = node.id * I_STRIDE;
  const shown = () => renderer.nodes.i32[offset + I_TEXTURE]!;
  const old = shown();
  const oldUv = stream.f32[8];
  const page = ops.texture[0];

  node.w = 40;
  renderer.update();
  const next = renderer.nodes.i32[offset + I_SOURCE_TEXTURE]!;
  upload();
  renderer.update();
  expect(textures.state[next]).toBe(TX_DECODED);
  expect(textures.wantCount[old]).toBe(1);
  expect(shown()).toBe(old);
  expect(ops.texture[0]).toBe(page);
  expect(stream.f32[8]).toBe(oldUv);
  expect(sizes()).toEqual([[43, 43]]);

  blocker.destroy();
  textures.now = () => GRACE_PERIOD;
  memory.cleanup();
  expect(memory.blocked).toBe(false);
  upload();
  renderer.update();
  expect(sizes()).toEqual([[43, 43], [72, 43]]);
  expect(shown()).toBe(next);
  expect(stream.quadCount).toBe(1);
  loader.destroy();
});

it("makes the first contain raster at the fitted size, including parent scale", () => {
  const { renderer, root, upload, sizes, stream, loader } = scene();
  const parent = renderer.createNode({ parent: root, w: 100, h: 100, scale: 1.5, pivot: 0, color: 0 });
  renderer.createNode({
    parent, vector: wideMark, x: 10, y: 10, w: 40, h: 40,
    textureOptions: { resizeMode: { type: "contain", y: 0.25 } },
  });
  renderer.update();
  renderer.update();
  expect(renderer.updateIterations).toBe(1);
  upload();
  renderer.update();
  expect(renderer.updateIterations).toBe(1);
  expect(sizes()).toEqual([[108, 54]]);
  expect(stream.quadCount).toBe(1);
  expect(stream.f32[6]! - stream.f32[0]!).toBeCloseTo(60);
  expect(stream.f32[13]! - stream.f32[1]!).toBeCloseTo(30);
  expect(stream.f32[1]).toBeCloseTo(Math.round(22.5 * 1.8) / 1.8);
  loader.destroy();
});

it("does not move or snap an old image while waiting for its contain vector", () => {
  const { renderer, root, upload, sizes, stream, ops, loader } = scene();
  const node = renderer.createNode({
    parent: root, x: 10.25, y: 10.25, w: 40, h: 40,
    texture: renderer.createTexture("ColorTexture", { color: 0xff0000ff }),
    textureOptions: { resizeMode: { type: "contain" } },
  });
  renderer.update();
  upload();
  renderer.update();
  const old = stream.f32.slice(0, 24);
  const oldTexture = ops.texture[0];

  node.vector = wideMark;
  renderer.update();
  expect(stream.f32.slice(0, 24)).toEqual(old);
  expect(ops.texture[0]).toBe(oldTexture);
  upload();
  renderer.update();
  expect(sizes()).toEqual([[72, 36]]);
  expect(stream.f32[1]).toBeCloseTo(20.25);
  expect(stream.f32[13]! - stream.f32[1]!).toBeCloseTo(20);
  expect(ops.texture[0]).not.toBe(oldTexture);
  loader.destroy();
});

it("rasters enough texels for the flipped, off-center region selected by cover", () => {
  const { renderer, root, upload, sizes, textures, stream, loader } = scene();
  const parent = renderer.createNode({ parent: root, w: 100, h: 100, scaleX: 1.5, color: 0 });
  const node = renderer.createNode({
    parent, x: 30, y: 20, vector: wideMark, w: 40, h: 40,
    textureOptions: { resizeMode: { type: "cover", clipX: 0.25 }, flipX: true },
  });
  renderer.update();
  upload();
  renderer.update();
  expect(sizes()).toEqual([[216, 72]]);
  const raster = renderer.nodes.i32[node.id * I_STRIDE + I_TEXTURE]!;
  expect(stream.f32[8]! * 512 - textures.slotX[raster]!).toBeCloseTo(27);
  expect((stream.f32[2]! - stream.f32[8]!) * 512).toBeCloseTo(108);
  expect((stream.f32[15]! - stream.f32[3]!) * 512).toBeCloseTo(72);
  loader.destroy();
});

it("waits for composed bounds before preloading a vector under an offscreen parent", () => {
  const { renderer, root, upload, sizes, textures, loader } = scene();
  const parent = renderer.createNode({ parent: root, x: root.w + 1000, w: 100, h: 100, scale: 2, color: 0 });
  const node = renderer.createNode({
    parent, vector: mark, x: 25, y: 25, w: 24, h: 24, textureOptions: { preload: true },
  });
  renderer.update();
  upload();
  expect(textures.cache.size).toBe(0);

  parent.x = 100;
  renderer.update();
  upload();
  expect(sizes()).toEqual([[86, 86]]);
  const source = renderer.nodes.i32[node.id * I_STRIDE + I_SOURCE_TEXTURE]!;
  parent.x = root.w + 1000;
  renderer.update();
  expect(textures.wantCount[source]).toBe(1);
  loader.destroy();
});

it("takes the focus scale endpoint while the glyph tint animates without extra rasters", () => {
  const { renderer, root, upload, sizes, textures, stream, loader } = scene();
  const button = renderer.createNode({ parent: root, x: 40, y: 42, w: 100, h: 100, color: 0 });
  const glyph = renderer.createNode({ parent: button, vector: mark, x: 30, y: 30, w: 37, h: 37 });
  renderer.update();
  upload();
  renderer.update();
  button.animate({ scale: 1.1 }, { duration: 160 }).start();
  glyph.animate({ color: 0x88ccffff }, { duration: 160 }).start();
  for (let i = 0; i < 14; i++) {
    renderer.step(16);
    renderer.update();
    expect(stream.quadCount).toBe(1);
    const source = renderer.nodes.i32[glyph.id * I_STRIDE + I_SOURCE_TEXTURE]!;
    expect(textures.props[source]).toMatchObject({ w: 73, h: 73 });
    upload();
    expect(sizes()).toEqual([[67, 67], [73, 73]]);
  }
  expect(glyph.color).toBe(0x88ccffff);
  button.animate({ scale: 1 }, { duration: 160 }).start();
  glyph.animate({ color: 0xffffffff }, { duration: 160 }).start();
  for (let i = 0; i < 14; i++) {
    renderer.step(16);
    renderer.update();
    upload();
  }
  expect(glyph.color).toBe(0xffffffff);
  expect(sizes()).toEqual([[67, 67], [73, 73]]);
  loader.destroy();
});

it("snaps a still quad but leaves a moving mark subpixel until it settles and shrinks", () => {
  const { renderer, root, upload, sizes, stream, loader } = scene();
  const node = renderer.createNode({ parent: root, vector: mark, x: 10.13, y: 11.13, w: 100, h: 100 });
  renderer.update();
  upload();
  renderer.update();
  expect(stream.f32[0]! * 1.8).toBeCloseTo(18, 5);
  node.x = 10.25;
  node.w = node.h = 50;
  for (let i = 0; i < 3; i++) {
    renderer.update();
    upload();
    expect(stream.f32[0]).toBeCloseTo(10.25, 5);
    expect(sizes()).toEqual([[180, 180]]);
  }
  renderer.update();
  upload();
  expect(stream.f32[0]! * 1.8).toBeCloseTo(18, 5);
  expect(sizes()).toEqual([[180, 180], [90, 90]]);
  loader.destroy();
});
