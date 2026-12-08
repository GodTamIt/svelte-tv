// SPDX-License-Identifier: Apache-2.0

import { flushSync } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { activeElement } from "../../src/core/activeElement.js";
import { ElementNode } from "../../src/core/elementNode.js";
import type { KeyHandler } from "../../src/core/focusKeyTypes.js";
import { createRenderer, getRootNode } from "../../src/mount.js";
import renderer from "svelte-tv-native/renderer";
import Scene from "./Scene.svelte";
import SceneBooleans from "./SceneBooleans.svelte";

vi.mock("../../src/engine/index.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/engine/index.js")>();

  class SceneNode {
    children: SceneNode[] = [];
    destroyed = false;
    parent: SceneNode | null = null;

    constructor(props: { parent?: SceneNode }) {
      Object.assign(this, props);
      this.parent?.children.push(this);
    }

    insertBefore(node: SceneNode, before: SceneNode | null) {
      node.detach();
      this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, node);
      node.parent = this;
    }

    detach() {
      if (!this.parent) return;
      this.parent.children.splice(this.parent.children.indexOf(this), 1);
      this.parent = null;
    }

    destroy() {
      this.detach();
      this.destroyed = true;
      for (const child of this.children.slice()) child.destroy();
    }
  }

  class RendererMain {
    root = new SceneNode({});
    stage = {};
    on() {}
    off() {}
    registerShaderType() {}
    createNode(props: { parent?: SceneNode }) { return new SceneNode(props); }
    createTextNode(props: { parent?: SceneNode }) { return new SceneNode(props); }
    destroy() { this.root.destroy(); }
  }

  return { ...original, RendererMain };
});

const ids = (parent: ElementNode) => parent.children.map((child) => child.id);
let scene: ReturnType<typeof createRenderer> | undefined;

afterEach(async () => {
  await scene?.destroy();
  scene = undefined;
});

describe("Svelte scene renderer", () => {
  it("mounts wrappers, forwards props and refs, and keeps keyed scene and draw order in sync", async () => {
    const onNative = vi.fn(function (this: ElementNode) { return true; });
    const onView = vi.fn(function (this: ElementNode) { return false; });
    const onText = vi.fn();
    scene = createRenderer({});
    const app = scene.render(Scene, { onNative, onView, onText });
    flushSync();

    const [view] = scene.rootNode.children as ElementNode[];
    expect(view).toBeInstanceOf(ElementNode);
    expect(getRootNode()).toBe(scene.rootNode);
    expect(app.ref()).toBe(view);
    expect(view.w).toBe(120);
    expect(view.h).toBe(72);
    expect(ids(scene.rootNode)).toEqual(["wrapper"]);
    expect(ids(view)).toEqual(["native", "a", "b", "c", "caption", "explicit"]);
    const [native, a, b, c, text, explicit] = view.children as ElementNode[];
    expect(onText).toHaveBeenCalledExactlyOnceWith(text);
    expect(text.text).toBe("before first!");
    expect(explicit.text).toBe("first");
    expect(renderer.getAttribute(view, "width")).toBe("120");

    const event = { key: "Enter" } as KeyboardEvent;
    expect((native.onEnter as KeyHandler).call(native, event, native, a, "Enter")).toBe(true);
    expect(onNative).toHaveBeenCalledExactlyOnceWith(event, native, a, "Enter");
    expect(onNative.mock.contexts[0]).toBe(native);
    expect((view.onEnter as KeyHandler).call(view, event, view, a)).toBe(false);
    expect(onView).toHaveBeenCalledExactlyOnceWith(event, view, a);
    expect(onView.mock.contexts[0]).toBe(view);

    const moved = [a, c].map((node) => {
      node.onRemove = vi.fn();
      node.onRender = vi.fn();
      return node;
    });
    flushSync(() => app.update(["c", "d", "a"], "second"));
    expect(ids(view)).toEqual(["native", "c", "d", "a", "caption", "explicit"]);
    for (const node of moved) {
      expect(node.onRemove).not.toHaveBeenCalled();
      expect(node.onRender).not.toHaveBeenCalled();
    }
    expect(view.children[1]).toBe(c);
    expect(view.children[3]).toBe(a);
    expect(renderer.getParent(b)).toBeNull();
    expect(b.parent).toBeUndefined();
    expect(renderer.hasAttribute(view, "width")).toBe(false);
    expect(renderer.getAttribute(view, "width")).toBeNull();
    expect(text.text).toBe("before second");
    expect(explicit.text).toBe("second");
    await Promise.resolve();
    expect(b.destroyed).toBe(true);
    expect((view.lng as { children: unknown[] }).children).toEqual(view.children.map((child) => child.lng));

    await scene.destroy();
    expect(getRootNode()).toBeUndefined();
    expect(scene.rootNode.children).toEqual([]);
    expect(app.ref()).toBeUndefined();
  });

  it("uses intrinsic scene boolean shorthands for focus and layout", async () => {
    scene = createRenderer({});
    scene.render(SceneBooleans);
    flushSync();
    await Promise.resolve();

    const [parent] = scene.rootNode.children;
    const [panel, caption, target, spread] = parent!.children as ElementNode[];
    expect(activeElement()?.id).toBe("target");
    expect(caption.skipFocus).toBe(true);
    expect(target.skipFocus).toBe(false);
    expect(spread.skipFocus).toBe(false);
    expect(panel.lng.clipping).toBe(true);
    expect(target.lng.clipping).toEqual([1, 2, 3, 4]);
    expect([panel.x, panel.y, panel.mountX, panel.mountY]).toEqual([100, 50, 0.5, 0.5]);
  });

  it("moves a same-tick reattachment to the end of the draw order without recreating it", async () => {
    scene = createRenderer({});
    const parent = renderer.createElement("view");
    const a = renderer.createElement("view");
    const b = renderer.createElement("view");
    const anchor = renderer.createComment("end");
    parent.display = "flex";
    a.w = b.w = 20;
    a.h = b.h = 10;
    const onCreate = a.onCreate = vi.fn();
    const onRemove = a.onRemove = vi.fn();
    const onRender = a.onRender = vi.fn();
    renderer.insert(scene.rootNode, parent, null);
    renderer.insert(parent, a, null);
    renderer.insert(parent, b, null);
    renderer.insert(parent, anchor, null);
    await Promise.resolve();
    expect([a.x, b.x]).toEqual([0, 20]);
    const backend = a.lng;

    renderer.remove(a);
    expect(backend.parent).toBe(parent.lng);
    renderer.insert(parent, a, anchor);
    await Promise.resolve();

    expect(parent.children).toEqual([b, a]);
    expect(renderer.getNextSibling(a)).toBe(anchor);
    expect(renderer.getParent(a)).toBe(parent);
    expect([a.x, b.x]).toEqual([20, 0]);
    expect((parent.lng as { children: unknown[] }).children).toEqual([b.lng, backend]);
    expect(a.lng).toBe(backend);
    expect(a.destroyed).toBe(false);
    expect(onCreate).toHaveBeenCalledOnce();
    expect(onRemove).toHaveBeenCalledOnce();
    expect(onRender).toHaveBeenCalledTimes(2);
  });

  it("drains fragments and keeps logical anchors out of navigation", () => {
    const parent = renderer.createElement("view");
    const first = renderer.createElement("view");
    const fragment = renderer.createFragment();
    const comment = renderer.createComment("anchor");
    const second = renderer.createElement("view");
    renderer.insert(fragment, comment, null);
    renderer.insert(fragment, second, null);
    renderer.insert(parent, first, null);
    renderer.insert(parent, fragment, first);

    expect(renderer.getFirstChild(fragment)).toBeNull();
    expect(renderer.getFirstChild(parent)).toBe(comment);
    expect(renderer.getNextSibling(comment)).toBe(second);
    expect(renderer.getLastChild(parent)).toBe(first);
    expect(renderer.getParent(comment)).toBe(parent);
    expect(parent.children).toEqual([second, first]);
    renderer.remove(comment);
    expect(renderer.getFirstChild(parent)).toBe(second);
    expect(renderer.getParent(comment)).toBeNull();
  });

  it("drains a large fragment before an end anchor without per-child source shifts or anchor searches", () => {
    const parent = renderer.createFragment();
    const fragment = renderer.createFragment();
    const anchor = renderer.createComment("end");
    const nodes = Array.from({ length: 1000 }, () => renderer.createComment(""));
    for (const node of nodes) renderer.insert(fragment, node, null);
    renderer.insert(parent, anchor, null);
    const sourceSplice = vi.spyOn(fragment.children, "splice");
    const findAnchor = vi.spyOn(parent.children, "indexOf");

    renderer.insert(parent, fragment, anchor);

    expect(sourceSplice.mock.calls.length).toBeLessThanOrEqual(1);
    expect(findAnchor.mock.calls.length).toBeLessThanOrEqual(1);
    expect(renderer.getFirstChild(fragment)).toBeNull();
    expect(parent.children).toEqual([...nodes, anchor]);
    expect(renderer.getParent(nodes[0]!)).toBe(parent);
    expect(renderer.getNextSibling(nodes[nodes.length - 1]!)).toBe(anchor);
  });

  it("drains text fragments without including their comments in the rendered text", () => {
    const parent = renderer.createElement("text");
    const fragment = renderer.createFragment();
    const a = renderer.createText("a");
    const b = renderer.createText("b");
    const anchor = renderer.createText("c");
    renderer.insert(parent, anchor, null);
    renderer.insert(fragment, a, null);
    renderer.insert(fragment, renderer.createComment("anchor"), null);
    renderer.insert(fragment, b, null);
    renderer.insert(parent, fragment, anchor);

    expect(parent.children).toEqual([a, b, anchor]);
    expect(parent.text).toBe("abc");
    renderer.setText(b, "B");
    expect(parent.text).toBe("aBc");
  });

  it("removes only the registered listener and restores the underlying scene handler", () => {
    const node = renderer.createElement("view");
    const original = vi.fn(() => false);
    const added = vi.fn(() => true);
    renderer.setAttribute(node, "onEnter", original);
    renderer.addEventListener(node, "Enter", added);
    expect((node.onEnter as () => unknown)()).toBe(true);
    expect(original).toHaveBeenCalledOnce();
    expect(added).toHaveBeenCalledOnce();
    renderer.removeEventListener(node, "Enter", added);
    expect(node.onEnter).toBe(original);
  });

  it("prevents a second scene until asynchronous teardown finishes", async () => {
    scene = createRenderer({});
    expect(() => createRenderer({})).toThrow("Destroy the active scene");
    const disposed = scene.destroy();
    expect(scene.destroy()).toBe(disposed);
    expect(() => createRenderer({})).toThrow("Destroy the active scene");
    await disposed;
    scene = createRenderer({});
    expect(getRootNode()).toBe(scene.rootNode);
  });
});
