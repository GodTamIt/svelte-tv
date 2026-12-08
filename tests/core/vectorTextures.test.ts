// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from "vitest";
import { VectorOp, type VectorData } from "../../src/vector.js";
import { NULL } from "../../src/engine/core/nodes/NodeFlags.js";
import { NodeStore } from "../../src/engine/core/nodes/NodeStore.js";
import { AtlasPages, PAGE_PADDING } from "../../src/engine/core/textures/AtlasPages.js";
import { Loader } from "../../src/engine/core/textures/Loader.js";
import { KIND_IMAGE, TextureStore } from "../../src/engine/core/textures/TextureStore.js";
import { Uploader } from "../../src/engine/core/textures/Uploader.js";
import { vectorTexture } from "../../src/engine/core/textures/VectorTextures.js";
import type { Platform } from "../../src/engine/platform/Platform.js";

const square: VectorData = {
  viewBox: [0, 0, 1, 1],
  paths: [{
    commands: [
      VectorOp.Move, 0, 0,
      VectorOp.Line, 1, 0,
      VectorOp.Line, 1, 1,
      VectorOp.Line, 0, 1,
      VectorOp.Close,
    ],
    rule: "nonzero",
    fill: 0xcc4422,
    opacity: 0.5,
  }],
};

function request(store: TextureStore, w: number, h: number): number {
  const rec = vectorTexture(store, square, w, h, true);
  store.ref(rec);
  store.want(rec, true);
  return rec;
}

function release(store: TextureStore, rec: number): void {
  store.unref(rec);
  store.unwant(rec);
}

it("shares only matching vector identities and sizes until the last reference leaves", async () => {
  const store = new TextureStore(new NodeStore());
  expect(vectorTexture(store, square, 24, 24, false)).toBe(NULL);
  const rec = request(store, 24, 24);
  expect(request(store, 24, 24)).toBe(rec);
  expect(vectorTexture(store, { ...square }, 24, 24, true)).not.toBe(rec);
  expect(vectorTexture(store, square, 24, 25, true)).not.toBe(rec);
  expect(vectorTexture(new TextureStore(new NodeStore()), square, 24, 24, false)).toBe(NULL);
  release(store, rec);
  await Promise.resolve();
  expect(vectorTexture(store, square, 24, 24, false)).toBe(rec);
  release(store, rec);
  expect(request(store, 24, 24)).toBe(rec);
  await Promise.resolve();
  expect(vectorTexture(store, square, 24, 24, false)).toBe(rec);
  release(store, rec);
  await Promise.resolve();
  expect(store.cache.size).toBe(0);
  expect(vectorTexture(store, square, 24, 24, false)).toBe(NULL);
});

it("removes abandoned vector work from both queues before recycling its record ids", async () => {
  const store = new TextureStore(new NodeStore());
  const decoded = request(store, 1, 1);
  expect(store.nextGenerated()).toBe(decoded);
  store.decoded(decoded, new Uint8Array(4), 1, 1, false);
  const queued = request(store, 2, 2);
  release(store, decoded);
  release(store, queued);
  await Promise.resolve();
  expect(store.pending).toBe(0);
  expect(store.decodedCount).toBe(0);
  const next = request(store, 3, 3);
  expect(next).toBe(queued);
  expect(store.nextGenerated()).toBe(next);
  expect(store.nextGenerated()).toBe(NULL);
});

it("packs premultiplied vectors into one page even with the image atlas off", () => {
  const store = new TextureStore(new NodeStore());
  const sink = {
    maxTextureSize: 32,
    createPage: vi.fn(),
    uploadSubImage: vi.fn(),
    uploadTexture: vi.fn(),
    uploadCompressed: vi.fn(),
    deleteTexture: vi.fn(),
  };
  store.sink = sink;
  const loader = new Loader({} as Platform, store, {
    numImageWorkers: 0,
    imageDecodeConcurrency: 1,
    createImageBitmapSupport: "basic",
    premultiplyAlphaHonored: false,
    pixelRatio: 1,
  });
  const atlas = new AtlasPages(store, sink, 32, false);
  const uploader = new Uploader(store, sink, () => 0, () => {}, null, atlas);
  const anchor = request(store, 4, 4);
  const cell = request(store, 6, 5);
  for (const [rec, group] of [[anchor, "left"], [cell, "right"]] as const) {
    const id = store.nodes.alloc();
    store.nodes.extras[id] = { atlasGroup: group };
    store.addOwner(rec, id);
  }
  const image = store.create(KIND_IMAGE, {}, null);
  store.want(image, true);
  expect(store.nextQueued()).toBe(image);
  store.decoded(image, new Uint8Array(4), 1, 1, true);
  loader.dispatch();
  uploader.run(false, Infinity);

  const page = store.drawId[anchor]!;
  const x = store.slotX[cell]!;
  const y = store.slotY[cell]!;
  expect(store.drawId[cell]).toBe(page);
  expect(sink.createPage).toHaveBeenCalledTimes(1);
  expect(sink.uploadTexture).toHaveBeenCalledWith(image, new Uint8Array(4), 1, 1, true);
  expect(sink.uploadSubImage.mock.calls[0]!.slice(0, 3)).toEqual([page, PAGE_PADDING, PAGE_PADDING]);
  const [, , , pixels, w, h, premultiply] = sink.uploadSubImage.mock.calls[1]!;
  expect([w, h, premultiply]).toEqual([6, 5, false]);
  expect(pixels.slice(0, 4)).toEqual(new Uint8Array([102, 34, 17, 128]));

  store.removeOwner(cell, store.ownerHead[cell]!);
  release(store, cell);
  const smaller = request(store, 5, 5);
  const exact = request(store, 6, 5);
  // A still-cached id can be taken again before the post-draw drain.
  expect(exact).toBe(cell);
  release(store, exact);
  uploader.run(false, Infinity);
  const replacement = request(store, 6, 5);
  loader.dispatch();
  uploader.run(false, Infinity);
  expect([store.slotX[smaller], store.slotY[smaller]]).not.toEqual([x, y]);
  expect([store.slotX[replacement], store.slotY[replacement]]).toEqual([x, y]);
  expect(store.drawId[replacement]).toBe(page);
  expect(sink.createPage).toHaveBeenCalledTimes(1);

  store.removeOwner(anchor, store.ownerHead[anchor]!);
  release(store, anchor);
  release(store, smaller);
  release(store, replacement);
  uploader.run(false, Infinity);
  expect(sink.deleteTexture).toHaveBeenCalledWith(page);
  expect(atlas.pages).toEqual([]);
  loader.destroy();
});
