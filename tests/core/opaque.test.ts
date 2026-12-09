// SPDX-License-Identifier: Apache-2.0
//
// A quad wholly under an `opaque` node drawn after it is not filled: a
// full-screen image under another cost a fill-bound TV GPU its whole area.
// Only what is sure to cover every pixel culls.

import { expect, it, vi } from "vitest";
import { RendererCore } from "../../src/engine/index.js";
import { Uploader } from "../../src/engine/core/textures/Uploader.js";
import { Rounded, RoundedWithShadow } from "../../src/engine/webgl-shaders.js";
import type { INodeProps } from "../../src/engine/core/nodes/Node.js";

function scene() {
  const renderer = new RendererCore();
  const sink = {
    maxTextureSize: 4096,
    createPage: vi.fn(),
    uploadSubImage: vi.fn(),
    uploadTexture: vi.fn(),
    uploadCompressed: vi.fn(),
    deleteTexture: vi.fn(),
  };
  renderer.textures.sink = sink;
  const uploader = new Uploader(renderer.textures, sink, () => 0, () => {});
  const upload = () => {
    for (let id = renderer.textures.nextQueued(); id !== -1; id = renderer.textures.nextQueued()) {
      renderer.textures.decoded(id, new Uint8Array(4), 1, 1, false);
    }
    uploader.run(false, Infinity);
  };
  /** Whether quad `q` of the last chunk still has an area. */
  const filled = (q: number) => {
    const f = renderer.stream.f32;
    const i = q * 24;
    return !(f[i + 6] === f[i] && f[i + 18] === f[i] && f[i + 19] === f[i + 1]);
  };
  return { renderer, root: renderer.root, upload, filled };
}

const under: Partial<INodeProps> = { x: 10, y: 10, w: 100, h: 100, color: 0x336699ff };
const over: Partial<INodeProps> = { x: 0, y: 0, w: 200, h: 200, color: 0x000000ff, opaque: true };

it("skips a quad wholly under an opaque one drawn after it", () => {
  const { renderer, root, filled } = scene();
  renderer.createNode({ parent: root, ...under });
  renderer.createNode({ parent: root, ...under, x: 150 });
  renderer.createNode({ parent: root, ...over });
  renderer.update();
  expect(renderer.scene.culled).toBe(1);
  expect([filled(0), filled(1), filled(2)]).toEqual([false, true, true]);
});

it("skips what an image covers once it has loaded, and its subtree's quads under it", () => {
  const { renderer, root, upload, filled } = scene();
  renderer.createNode({ parent: root, ...under });
  renderer.createNode({ parent: root, ...over, color: 0xffffffff, src: "backdrop.jpg" });
  renderer.update();
  expect(renderer.scene.culled).toBe(0);
  upload();
  renderer.update();
  expect(renderer.scene.culled).toBe(1);
  expect(filled(0)).toBe(false);
});

it.each([
  ["drawn before it", { zIndex: -1 }],
  ["translucent", { alpha: 0.5 }],
  ["of a translucent colour", { color: 0x000000fe }],
  ["rotated", { rotation: 0.1 }],
  ["smaller than the quad", { x: 20, y: 20, w: 50, h: 50 }],
  ["without the hint", { opaque: false }],
] as [string, Partial<INodeProps>][])("draws a quad under a node %s", (_name, props) => {
  const { renderer, root, filled } = scene();
  renderer.createNode({ parent: root, ...under });
  renderer.createNode({ parent: root, ...over, ...props });
  renderer.update();
  expect(renderer.scene.culled).toBe(0);
  expect(filled(0) || filled(1)).toBe(true);
});

it("draws a quad under an opaque node with rounded corners", () => {
  const { renderer, root } = scene();
  renderer.registerShaderType("rounded", Rounded);
  renderer.createNode({ parent: root, ...under });
  renderer.createNode({ parent: root, ...over, shader: renderer.createShader("rounded", { radius: 8 }) });
  renderer.update();
  expect(renderer.scene.culled).toBe(0);
});

it("draws a quad under an opaque node its clip cuts into", () => {
  const { renderer, root } = scene();
  renderer.createNode({ parent: root, ...under });
  const frame = renderer.createNode({ parent: root, x: 0, y: 0, w: 60, h: 60, clipping: true });
  renderer.createNode({ parent: frame, ...over });
  renderer.update();
  expect(renderer.scene.culled).toBe(0);
});

it("leaves a quad that may draw past its vertices", () => {
  const { renderer, root } = scene();
  renderer.registerShaderType("shadowed", RoundedWithShadow);
  // Its rectangle is inside the opaque node; its shadow, grown in the vertex stage, is not.
  renderer.createNode({ parent: root, ...under, x: 2, y: 2, shader: renderer.createShader("shadowed", { radius: 8, "shadow-blur": 20 }) });
  renderer.createNode({ parent: root, ...over });
  renderer.update();
  expect(renderer.scene.culled).toBe(0);
});
