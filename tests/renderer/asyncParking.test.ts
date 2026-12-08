// SPDX-License-Identifier: Apache-2.0

import "svelte/internal/flags/async";
import type { INode, RendererCore } from "../../src/engine/index.js";
import { flushSync, fork } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import { activeElement } from "../../src/core/activeElement.js";
import type { ElementNode } from "../../src/core/elementNode.js";
import { focusPath, useFocusManager, type KeyEventTarget } from "../../src/core/focusManager.js";
import { createRenderer } from "../../src/mount.js";
import renderer from "svelte-tv-native/renderer";
import ParkedBranch from "./ParkedBranch.svelte";

vi.mock("../../src/engine/index.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/engine/index.js")>();
  class HeadlessRenderer extends original.RendererCore {
    destroy() { this.root.destroy(); }
  }
  return { ...original, RendererMain: HeadlessRenderer };
});

let scene: ReturnType<typeof createRenderer> | undefined;

afterEach(async () => {
  await scene?.destroy();
  scene = undefined;
});

const handle = (node: ElementNode) => node.lng as INode;

it("detaches a branch Svelte retains for a pending async fork and restores it on commit", async () => {
  scene = createRenderer({});
  const app = scene.render(ParkedBranch);
  flushSync();
  await Promise.resolve();

  const row = scene.rootNode.searchChildrenById("row")!;
  const branch = row.searchChildrenById("branch")!;
  const leaf = row.searchChildrenById("leaf")!;
  const tail = row.searchChildrenById("tail")!;
  const core = scene.renderer as RendererCore;
  const quadCount = () => {
    core.update();
    return core.stream.quadCount;
  };
  const backend = handle(branch);
  const leafBackend = handle(leaf);
  const onRemove = branch.onRemove = vi.fn();
  const onRender = branch.onRender = vi.fn();
  const onDestroy = branch.onDestroy = vi.fn();
  const onCreate = branch.onCreate = vi.fn();
  const onEnter = leaf.onEnter = vi.fn();
  const addEventListener = vi.fn<KeyEventTarget["addEventListener"]>();
  expect(tail.x).toBe(20);
  expect(activeElement()).toBe(leaf);
  expect(quadCount()).toBe(1);

  const pending = fork(() => app.pin());
  const stopKeys = useFocusManager(undefined, { addEventListener, removeEventListener() {} });
  try {
    flushSync(() => app.close());
    expect(renderer.getNodeType(renderer.getParent(branch)!)).toBe("fragment");
    expect(branch.parent).toBeUndefined();
    expect(backend.parent).toBeNull();
    expect(leafBackend.parent).toBe(backend);
    expect(handle(row).children).toEqual([tail.lng]);
    expect(row.children).toEqual([tail]);
    expect(quadCount()).toBe(0);
    const keydown = addEventListener.mock.calls[0]![1];
    keydown({ key: "Enter", keyCode: 13, repeat: false });
    expect(onEnter).not.toHaveBeenCalled();
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(branch);
    expect(onRender).not.toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();
    expect(tail.x).toBe(0);
    expect(activeElement()).toBe(tail);
    expect(focusPath()).toEqual([tail, row, scene.rootNode]);

    leaf.setFocus();
    await Promise.resolve();
    expect(activeElement()).toBe(tail);
    leaf.autofocus = true;
    await Promise.resolve();
    expect(activeElement()).toBe(tail);

    await pending.commit();
    await Promise.resolve();
    expect(row.children).toEqual([branch, tail]);
    expect(handle(row).children).toEqual([backend, tail.lng]);
    expect(quadCount()).toBe(1);
    expect(handle(branch)).toBe(backend);
    expect(handle(leaf)).toBe(leafBackend);
    expect(tail.x).toBe(20);
    expect(activeElement()).toBe(leaf);
    expect(focusPath()).toEqual([leaf, branch, row, scene.rootNode]);
    expect(onRender).toHaveBeenCalledExactlyOnceWith(branch);
    expect(onCreate).not.toHaveBeenCalled();
    expect(onDestroy).not.toHaveBeenCalled();
  } finally {
    stopKeys();
    pending.discard();
  }
});

it("releases a parked branch when its enclosing scene unmounts before the fork settles", async () => {
  scene = createRenderer({});
  const app = scene.render(ParkedBranch);
  flushSync();
  const row = scene.rootNode.searchChildrenById("row")!;
  const branch = row.searchChildrenById("branch")!;
  const leaf = row.searchChildrenById("leaf")!;
  const backend = handle(branch);
  const leafBackend = handle(leaf);
  const pending = fork(() => app.pin());
  try {
    flushSync(() => app.close());
    expect(renderer.getNodeType(renderer.getParent(branch)!)).toBe("fragment");
    expect(backend.parent).toBeNull();
    expect(backend.destroyed).toBe(false);

    await scene.destroy();
    expect(handle(row).destroyed).toBe(true);
    expect(backend.destroyed).toBe(true);
    expect(leafBackend.destroyed).toBe(true);
  } finally {
    pending.discard();
  }
});

it("does not repeat an explicit destroy hook still pending at scene teardown", async () => {
  scene = createRenderer({});
  const fragment = renderer.createFragment();
  const branch = renderer.createElement("view");
  let finishCleanup!: () => void;
  const cleanup = new Promise<void>((resolve) => { finishCleanup = resolve; });
  const onDestroy = branch.onDestroy = vi.fn(() => cleanup);
  renderer.insert(scene.rootNode, branch, null);
  const backend = handle(branch);
  const destroy = vi.spyOn(backend, "destroy");
  renderer.insert(fragment, branch, null);
  renderer.remove(branch);

  try {
    await Promise.resolve();
    expect(onDestroy).toHaveBeenCalledExactlyOnceWith(branch);
    expect(backend.destroyed).toBe(false);
    await scene.destroy();
    expect(backend.destroyed).toBe(true);
  } finally {
    finishCleanup();
  }

  await Promise.resolve();
  expect(onDestroy).toHaveBeenCalledExactlyOnceWith(branch);
  expect(destroy).toHaveBeenCalledOnce();
});

it("does not dispatch input through the old path after a leaf leaves a parked ancestor", async () => {
  scene = createRenderer({});
  const root = scene.rootNode;
  const branch = renderer.createElement("view");
  const leaf = renderer.createElement("view");
  const fragment = renderer.createFragment();
  const onCaptureEnter = branch.onCaptureEnter = vi.fn(() => true);
  const onEnter = leaf.onEnter = vi.fn(() => true);
  renderer.insert(branch, leaf, null);
  renderer.insert(root, branch, null);
  leaf.setFocus();
  await Promise.resolve();
  expect(focusPath()).toEqual([leaf, branch, root]);

  const addEventListener = vi.fn<KeyEventTarget["addEventListener"]>();
  const stopKeys = useFocusManager(undefined, { addEventListener, removeEventListener() {} });
  try {
    const keydown = addEventListener.mock.calls[0]![1];
    const press = () => keydown({ key: "Enter", keyCode: 13, repeat: false });
    renderer.insert(fragment, branch, null);
    renderer.insert(root, leaf, null);
    press();
    expect(onCaptureEnter).not.toHaveBeenCalled();

    await Promise.resolve();
    expect(focusPath()).toEqual([leaf, root]);
    press();
    expect(onEnter).toHaveBeenCalledOnce();
    expect(onCaptureEnter).not.toHaveBeenCalled();
  } finally {
    stopKeys();
    renderer.remove(branch);
  }
});

it("renders a parked child in order when its new parent first renders", async () => {
  scene = createRenderer({});
  const branch = renderer.createElement("view");
  const fragment = renderer.createFragment();
  const parent = renderer.createElement("view");
  const first = renderer.createElement("view");
  const last = renderer.createElement("view");
  const onRender = branch.onRender = vi.fn();
  const onRemove = branch.onRemove = vi.fn();
  renderer.insert(scene.rootNode, branch, null);
  const backend = handle(branch);

  renderer.remove(branch);
  renderer.insert(fragment, branch, null);
  renderer.insert(parent, first, null);
  renderer.insert(parent, fragment, null);
  renderer.insert(parent, last, null);
  await Promise.resolve();
  expect(branch.destroyed).toBe(false);
  expect(backend.parent).toBeNull();
  expect(onRemove).toHaveBeenCalledExactlyOnceWith(branch);
  expect(onRender).toHaveBeenCalledOnce();

  renderer.insert(scene.rootNode, parent, null);
  expect(handle(parent).children).toEqual([first.lng, backend, last.lng]);
  expect(onRender).toHaveBeenCalledTimes(2);
});

it("destroys a node removed from a fragment without reattaching it", async () => {
  scene = createRenderer({});
  const branch = renderer.createElement("view");
  const fragment = renderer.createFragment();
  const onDestroy = branch.onDestroy = vi.fn();
  renderer.insert(scene.rootNode, branch, null);
  renderer.insert(fragment, branch, null);
  expect(handle(branch).parent).toBeNull();
  renderer.remove(branch);
  await Promise.resolve();
  expect(branch.destroyed).toBe(true);
  expect(onDestroy).toHaveBeenCalledExactlyOnceWith(branch);
});
