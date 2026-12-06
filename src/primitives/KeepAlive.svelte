<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import { getAllContexts, unmount, untrack } from "svelte";
  import { activeElement } from "../core/activeElement.js";
  import { ElementNode } from "../core/elementNode.js";
  import { createFocusSignal } from "../core/focusSignal.js";
  import type { ViewProps } from "../elements.js";
  import SceneContent from "./SceneContent.svelte";
  import { mountScene } from "./sceneMount.js";
  import { provideShown } from "./shown.js";
  import { keepAliveElements, keepAliveRouteElements, removeKeepAlive, removeKeepAliveRouteEntry, storeSceneKeepAlive } from "./keepAlive.js";

  interface Props extends ViewProps {
    id: string;
    shouldDispose?: (id: string) => boolean;
    route?: boolean;
    routeId?: string;
    active?: boolean;
    onAliveChange?: (alive: boolean) => void;
  }

  let { id, shouldDispose, route, routeId, active = true, onAliveChange, onRender, onRemove, transition, children, ref, ...props }: Props = $props();
  const context = new Map(getAllContexts());
  provideShown(() => active, context);
  let host = $state.raw<ElementNode>();

  function contains(node: ElementNode, child: ElementNode | undefined) {
    for (let parent = child; parent; parent = parent.parent) if (parent === node) return true;
    return false;
  }

  $effect(() => {
    if (!host || !active) return;
    const parent = host;
    const key = id;
    const map = route ? keepAliveRouteElements : keepAliveElements;
    const remove = route ? removeKeepAliveRouteEntry : removeKeepAlive;
    let root = parent;
    while (root.parent) root = root.parent;
    return untrack(() => {
      let entry = map.get(key);
      if (entry && (entry.node?.destroyed || shouldDispose?.(key))) {
        remove(key);
        entry = undefined;
      }
      if (!entry?.node) {
        const node = new ElementNode("view");
        Object.assign(node, props, { forwardFocus: 0, transition: transition ?? { alpha: true } });
        parent.insertChild(node);
        node.render();
        const [isAlive, setAlive] = createFocusSignal(true);
        node.onRender = () => { setAlive(true); };
        node.onRemove = () => { setAlive(false); };
        const instance = children ? mountScene(SceneContent, node, { children }, context) : undefined;
        entry = { id: key, routeId, node, isAlive, dispose() {
          const removed = instance && unmount(instance);
          try {
            node.parent?.removeChild(node);
            node.destroy();
          } catch (error) {
            // Keep the synchronous failure without leaking a second rejection from Svelte.
            void removed?.catch(() => {});
            throw error;
          }
          return removed;
        } };
        storeSceneKeepAlive(map, root, entry);
      } else {
        storeSceneKeepAlive(map, root, entry);
        parent.insertChild(entry.node);
        entry.node.render();
      }
      const cached = entry;
      const node = cached.node!;
      node.skipFocus = props.skipFocus;
      if (onRender) onRender.call(node, node);
      else node.alpha = props.alpha ?? 1;
      if (typeof ref === "function") ref(node);
      onAliveChange?.(true);
      const saved = route ? cached.savedFocusedElement : undefined;
      cached.savedFocusedElement = undefined;
      if (saved && !saved.destroyed && contains(node, saved)) {
        // The viewer's place wins over anything that asked for focus while hidden.
        node._discardSuspendedAutofocus();
        saved.setFocus();
      } else {
        node._suspendAutofocus = false;
        if (route) node.setFocus();
      }
      return () => {
        if (map.get(key) !== cached || node.parent !== parent) return;
        if (route && contains(node, activeElement())) cached.savedFocusedElement = activeElement();
        if (onRemove) onRemove.call(node, node);
        else node.alpha = 0;
        node.skipFocus = true;
        // Late data in a hidden page must not pull focus off the visible one.
        node._suspendAutofocus = true;
        onAliveChange?.(false);
        root.insertChild(node);
      };
    });
  });
</script>

<view bind:this={host} forwardFocus={0} skipFocus={!active} />
