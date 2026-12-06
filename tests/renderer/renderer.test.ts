// SPDX-License-Identifier: BSD-2-Clause

import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ElementNode } from '../../src/core/elementNode.js';
import type { KeyHandler } from '../../src/core/focusKeyTypes.js';
import { createRenderer, getRootNode } from '../../src/mount.js';
import renderer from 'svelte-tv/renderer';
import Scene from './Scene.svelte';

vi.mock('@solidtv/renderer', async (importOriginal) => {
  const original = await importOriginal<typeof import('@solidtv/renderer')>();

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

describe('Svelte scene renderer', () => {
  it('mounts wrappers, forwards props and refs, and keeps keyed scene and draw order in sync', async () => {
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
    expect(ids(scene.rootNode)).toEqual(['wrapper']);
    expect(ids(view)).toEqual(['native', 'a', 'b', 'c', 'caption', 'explicit']);
    const [native, a, b, c, text, explicit] = view.children as ElementNode[];
    expect(onText).toHaveBeenCalledExactlyOnceWith(text);
    expect(text.text).toBe('before first!');
    expect(explicit.text).toBe('first');
    expect(renderer.getAttribute(view, 'width')).toBe('120');

    const event = { key: 'Enter' } as KeyboardEvent;
    expect((native.onEnter as KeyHandler).call(native, event, native, a, 'Enter')).toBe(true);
    expect(onNative).toHaveBeenCalledExactlyOnceWith(event, native, a, 'Enter');
    expect(onNative.mock.contexts[0]).toBe(native);
    expect((view.onEnter as KeyHandler).call(view, event, view, a)).toBe(false);
    expect(onView).toHaveBeenCalledExactlyOnceWith(event, view, a);
    expect(onView.mock.contexts[0]).toBe(view);

    flushSync(() => app.update(['c', 'd', 'a'], 'second'));
    expect(ids(view)).toEqual(['native', 'c', 'd', 'a', 'caption', 'explicit']);
    expect(view.children[1]).toBe(c);
    expect(view.children[3]).toBe(a);
    expect(renderer.getParent(b)).toBeNull();
    expect(b.parent).toBeUndefined();
    expect(renderer.hasAttribute(view, 'width')).toBe(false);
    expect(renderer.getAttribute(view, 'width')).toBeNull();
    expect(text.text).toBe('before second');
    expect(explicit.text).toBe('second');
    await Promise.resolve();
    expect(b.destroyed).toBe(true);
    expect((view.lng as { children: unknown[] }).children).toEqual(view.children.map((child) => child.lng));

    await scene.destroy();
    expect(getRootNode()).toBeUndefined();
    expect(scene.rootNode.children).toEqual([]);
    expect(app.ref()).toBeUndefined();
  });

  it('drains fragments and keeps logical anchors out of navigation', () => {
    const parent = renderer.createElement('view');
    const first = renderer.createElement('view');
    const fragment = renderer.createFragment();
    const comment = renderer.createComment('anchor');
    const second = renderer.createElement('view');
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

  it('removes only the registered listener and restores the underlying scene handler', () => {
    const node = renderer.createElement('view');
    const original = vi.fn(() => false);
    const added = vi.fn(() => true);
    renderer.setAttribute(node, 'onEnter', original);
    renderer.addEventListener(node, 'Enter', added);
    expect((node.onEnter as () => unknown)()).toBe(true);
    expect(original).toHaveBeenCalledOnce();
    expect(added).toHaveBeenCalledOnce();
    renderer.removeEventListener(node, 'Enter', added);
    expect(node.onEnter).toBe(original);
  });

  it('prevents a second scene until asynchronous teardown finishes', async () => {
    scene = createRenderer({});
    expect(() => createRenderer({})).toThrow('Destroy the active scene');
    const disposed = scene.destroy();
    expect(scene.destroy()).toBe(disposed);
    expect(() => createRenderer({})).toThrow('Destroy the active scene');
    await disposed;
    scene = createRenderer({});
    expect(getRootNode()).toBe(scene.rootNode);
  });
});
