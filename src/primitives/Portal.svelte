<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import { getAllContexts, unmount, untrack, type Snippet } from 'svelte';
  import { ElementNode } from '../core/elementNode.js';
  import renderer from '../renderer.js';
  import SceneContent from './SceneContent.svelte';
  import { mountScene } from './sceneMount.js';

  let { mount, children }: { mount?: string | ElementNode; children: Snippet } = $props();
  const context = getAllContexts();
  const start = renderer.createComment('portal');
  const end = renderer.createComment('/portal');
  let anchor = $state.raw<ElementNode>();
  let mounted = $state.raw(false);

  function targetFor(origin: ElementNode) {
    const destination = mount;
    let root = origin;
    while (root.parent) root = root.parent;
    return typeof destination === 'string' ? root.searchChildrenById(destination) ?? root : destination ?? root;
  }

  $effect(() => {
    if (!anchor) return;
    const origin = anchor;
    const target = untrack(() => targetFor(origin));
    renderer.insert(target, start, null);
    renderer.insert(target, end, null);
    const instance = mountScene(SceneContent, target, { get children() { return children; } }, context, end);
    mounted = true;
    return () => {
      void unmount(instance);
      renderer.remove(start);
      renderer.remove(end);
    };
  });

  $effect(() => {
    if (!anchor || !mounted) return;
    const target = targetFor(anchor);
    if (target === renderer.getParent(start)) return;

    // Move the complete Svelte range, including internal anchors, without remounting it.
    type SceneChild = Parameters<typeof renderer.getNextSibling>[0];
    const next = (node: SceneChild) => renderer.getNextSibling(node) as SceneChild | null;
    const range: SceneChild[] = [start];
    for (let node = next(start); node; node = next(node)) {
      range.push(node);
      if (node === end) break;
      if (node instanceof ElementNode) {
        for (let parent: ElementNode | undefined = target; parent; parent = parent.parent) {
          if (parent === node) return;
        }
      }
    }
    if (range[range.length - 1] === end) for (const node of range) renderer.insert(target, node, null);
  });
</script>

<view bind:this={anchor} skipFocus />
