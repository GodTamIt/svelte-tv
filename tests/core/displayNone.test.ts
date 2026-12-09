// SPDX-License-Identifier: Apache-2.0
//
// `display: "none"` takes an element out of its parent's flex and out of
// drawing, and the parent lays out again by itself, as it does when a child
// leaves the layout (`flexItem`) or changes size. An app hiding a mounted
// part used alpha 0, flexItem false and an updateLayout() call by hand.

import { afterEach, expect, it, vi } from "vitest";
import { RendererCore } from "../../src/engine/index.js";
import type { ElementNode } from "../../src/core/elementNode.js";
import { clearDestroyedFocus } from "../../src/core/focusManager.js";
import { createRenderer } from "../../src/mount.js";
import adapter from "../../src/renderer.js";

vi.mock("../../src/engine/index.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/engine/index.js")>();
  class HeadlessRenderer extends original.RendererCore {
    destroy() {
      this.root.destroy();
    }
  }
  return { ...original, RendererMain: HeadlessRenderer };
});

let scene: ReturnType<typeof createRenderer> | undefined;

afterEach(async () => {
  await scene?.destroy();
  scene = undefined;
  clearDestroyedFocus();
});

function insert(parent: ElementNode, props: Partial<ElementNode>) {
  const node = adapter.createElement("view");
  Object.assign(node, props);
  adapter.insert(parent, node, null);
  return node;
}

function row() {
  scene = createRenderer({});
  const core = scene.renderer as RendererCore;
  const outer = insert(scene.rootNode, { display: "flex", w: 200, h: 40, gap: 5 });
  const first = insert(outer, { w: 10, h: 10, color: 0xff0000ff });
  const middle = insert(outer, { w: 20, h: 10, color: 0x00ff00ff });
  const last = insert(outer, { w: 30, h: 10, color: 0x0000ffff });
  return { core, outer, first, middle, last };
}

const settle = () => Promise.resolve();

it("takes a display none element out of the flex and lays the parent out again", async () => {
  const { middle, last } = row();
  await settle();
  expect(last.x).toBe(40);

  middle.display = "none";
  await settle();
  expect(last.x).toBe(15);

  middle.display = undefined;
  await settle();
  expect(last.x).toBe(40);
});

it("lays the parent out again when a child leaves the flex or changes size", async () => {
  const { middle, last } = row();
  await settle();

  middle.flexItem = false;
  await settle();
  expect(last.x).toBe(15);

  middle.flexItem = true;
  await settle();
  expect(last.x).toBe(40);

  middle.width = 50;
  await settle();
  expect(last.x).toBe(70);
});

it("draws neither a display none node nor its subtree, and keeps its alpha", async () => {
  const { core, middle } = row();
  const child = insert(middle, { w: 5, h: 5, color: 0xffffffff });
  await settle();
  core.update();
  const quads = core.scene.quads;
  expect(quads).toBe(4);

  middle.display = "none";
  middle.alpha = 0.5;
  core.update();
  expect(core.scene.quads).toBe(2);
  expect(middle.alpha).toBe(0.5);

  middle.display = "flex";
  core.update();
  expect(core.scene.quads).toBe(4);
  expect(child.parent).toBe(middle);
});

it("lays out a flex element that was display none when it is shown", async () => {
  const { outer, last } = row();
  const wrapper = insert(outer, { display: "none", h: 10, gap: 4 });
  const a = insert(wrapper, { w: 12, h: 10, color: 0xff0000ff });
  const b = insert(wrapper, { w: 8, h: 10, color: 0x00ff00ff });
  await settle();

  wrapper.display = "flex";
  await settle();
  expect(b.x).toBe(a.w + 4);
  expect(wrapper.w).toBe(24);
  expect(wrapper.x).toBe(last.x + last.w + 5);
});
