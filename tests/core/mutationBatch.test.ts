// SPDX-License-Identifier: Apache-2.0

import { RendererCore } from "../../src/engine/index.js";
import { afterEach, expect, it, vi } from "vitest";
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

function start() {
  scene = createRenderer({});
  return { core: scene.renderer as RendererCore, root: scene.rootNode };
}

function insert(parent: ElementNode, name: string, props: Partial<ElementNode>) {
  const node = adapter.createElement(name);
  Object.assign(node, props);
  adapter.insert(parent, node, null);
  return node;
}

function textHandle(node: ElementNode) {
  return node.lng as ReturnType<RendererCore["createTextNode"]>;
}

function measure(core: RendererCore, node: ElementNode, w: number) {
  const handle = textHandle(node);
  core.nodes.applySize(handle.id, w, 10);
  core.textEvents.queue(handle, "loaded", {
    type: "text", dimensions: { w, h: 10 }, truncated: false,
  });
}

afterEach(async () => {
  vi.restoreAllMocks();
  await scene?.destroy();
  scene = undefined;
  clearDestroyedFocus();
});

it("drains nested layout bottom-up in one microtask without requesting a renderer walk", async () => {
  const { core, root } = start();
  const reprocess = vi.spyOn(core, "reprocessUpdates");
  const microtask = vi.spyOn(globalThis, "queueMicrotask");
  const outer = insert(root, "view", { display: "flex", w: 200, h: 40 });
  const inner = insert(outer, "view", { display: "flex", w: 0, h: 20 });
  const item = insert(inner, "view", { w: 28, h: 10 });
  const tail = insert(outer, "view", { w: 5, h: 10 });
  const layouts: ElementNode[] = [];
  outer.onLayout = inner.onLayout = (node) => { layouts.push(node); };

  expect(layouts).toEqual([]);
  await Promise.resolve();
  expect(layouts).toEqual([inner, outer]);
  expect([inner.w, tail.x]).toEqual([28, 28]);
  expect(reprocess).not.toHaveBeenCalled();
  expect(microtask).toHaveBeenCalledTimes(1);

  item.w = 40;
  inner.updateLayout();
  expect(inner.w).toBe(40);
  await Promise.resolve();
  expect(tail.x).toBe(40);
});

it("lays out after deletion and before publishing focus", async () => {
  const { root } = start();
  const order: string[] = [];
  const row = insert(root, "view", { display: "flex", w: 100, h: 10 });
  const removed = insert(row, "view", { w: 10, h: 10 });
  const focused = insert(row, "view", { w: 10, h: 10 });
  await Promise.resolve();
  removed.onDestroy = () => { order.push("delete"); };
  row.onLayout = () => { order.push("layout"); };
  focused.onFocus = () => { order.push(`focus at ${focused.x}`); };

  adapter.remove(removed);
  focused.setFocus();
  await Promise.resolve();

  expect(order).toEqual(["delete", "layout", "focus at 0"]);
  expect(removed.destroyed).toBe(true);
});

it("batches late text sizes into the current update and emits the revised geometry", async () => {
  const { core, root } = start();
  const row = insert(root, "view", { display: "flex", flexBoundary: "fixed", w: 100, h: 20 });
  const first = insert(row, "text", { w: 10, h: 10 });
  const second = insert(row, "text", { w: 10, h: 10 });
  const tail = insert(row, "view", { w: 5, h: 10, color: 0xffffffff });
  await Promise.resolve();
  core.update();
  expect(tail.x).toBe(20);

  const reprocess = vi.spyOn(core, "reprocessUpdates");
  const layout = vi.spyOn(row, "updateLayout");
  const microtask = vi.spyOn(globalThis, "queueMicrotask");
  measure(core, first, 30);
  measure(core, second, 40);
  expect(layout).not.toHaveBeenCalled();
  core.update();

  expect(reprocess).toHaveBeenCalledTimes(1);
  expect(layout).toHaveBeenCalledTimes(1);
  expect(core.updateIterations).toBe(2);
  expect(core.stream.quadCount).toBe(1);
  expect(core.stream.f32[0]).toBe(70);
  await Promise.resolve();
  expect(layout).toHaveBeenCalledTimes(1);
  expect(microtask).toHaveBeenCalledTimes(1);
});

it("ignores a measurement delivered after the text has been detached", async () => {
  const { core, root } = start();
  const row = insert(root, "view", { display: "flex", w: 100, h: 20 });
  const text = insert(row, "text", { w: 10, h: 10 });
  await Promise.resolve();
  const reprocess = vi.spyOn(core, "reprocessUpdates");
  const layout = vi.spyOn(row, "updateLayout");

  adapter.remove(text);
  measure(core, text, 30);
  core.update();
  expect(reprocess).not.toHaveBeenCalled();
  expect(layout).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(layout).toHaveBeenCalledTimes(1);
  expect(text.destroyed).toBe(true);
});

it("uses only the microtask when a measurement has no active scene", async () => {
  const core = new RendererCore();
  const row = adapter.createElement("view");
  const text = adapter.createElement("text");
  row.insertChild(text);
  row.lng = core.root;
  text.lng = core.createTextNode({ parent: core.root });
  text._layoutOnLoad();
  const reprocess = vi.spyOn(core, "reprocessUpdates");
  const layout = vi.spyOn(row, "updateLayout");

  measure(core, text, 30);
  core.update();
  expect(reprocess).not.toHaveBeenCalled();
  expect(layout).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(layout).toHaveBeenCalledTimes(1);
  core.root.destroy();
});

it("uses the microtask fallback and ignores a retained callback from the previous stage", async () => {
  const { core, root } = start();
  const row = insert(root, "view", { display: "flex", w: 100, h: 20 });
  const text = insert(row, "text", { w: 10, h: 10 });
  await Promise.resolve();
  const reprocess = vi.spyOn(core, "reprocessUpdates");
  const layout = vi.spyOn(row, "updateLayout");
  textHandle(text).emit("loaded");
  const stale = reprocess.mock.calls[0]?.[0];
  expect(stale).toBeTypeOf("function");
  expect(layout).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(layout).toHaveBeenCalledTimes(1);

  await scene!.destroy();
  const next = start();
  const newRow = insert(next.root, "view", { display: "flex", w: 100, h: 20 });
  insert(newRow, "view", { w: 20, h: 10 });
  const newLayout = vi.spyOn(newRow, "updateLayout");
  stale!();
  expect(newLayout).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(newLayout).toHaveBeenCalledTimes(1);
});
