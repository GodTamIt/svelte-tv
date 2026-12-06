<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->

<script lang="ts" generics="T">
  import { untrack } from "svelte";
  import View from "../View.svelte";
  import { ElementNode, hasFocus, type INode } from "../core/index.js";
  import type { GridProps } from "./types.js";
  import { chainFunctions } from "./utils/chainFunctions.js";
  import { clamp } from "./utils/handleNavigation.js";

  let {
    items, children, itemWidth = 300, itemHeight = 300, itemOffset = 0,
    columns: columnCount = 4, looping, scroll = "auto", selected, ref, y = 0,
    onSelectedChanged, onUp, onDown, onLeft, onRight, onFocus, ...props
  }: GridProps<T> = $props();

  let view = $state.raw<ElementNode>();
  let focusedIndex = $state(untrack(() => selected ?? 0));
  let topRow = 0;
  const columns = $derived(Math.max(1, columnCount || 4));
  const width = $derived(itemWidth + itemOffset);
  const height = $derived(itemHeight + itemOffset);
  const rows = $derived(Math.ceil(items.length / columns));
  const scrollY = $derived.by(() => {
    if (scroll === "none") return y;
    const row = Math.floor(focusedIndex / columns);
    if (scroll !== "edge") return y - row * height;
    const parent = view?.parent;
    const parentTop = parent?.absY ?? 0;
    const bottom = parent?.clipping
      ? parentTop + parent.height
      : (view?.lng as INode | undefined)?.stage.root.h;
    if (bottom === undefined) return y;
    const visibleRows = Math.max(1, Math.floor((bottom - parentTop - y + itemOffset) / height));
    topRow = Math.min(row, Math.max(topRow, row - visibleRows + 1));
    return y - topRow * height;
  });

  function setRef(node: ElementNode) {
    view = node;
    ref?.(node);
  }

  function focusAt(index: number) {
    const node = view?.children[index];
    if (!view || !(node instanceof ElementNode) || node.skipFocus || hasFocus(node)) return false;
    focusedIndex = index;
    node.setFocus();
    onSelectedChanged?.call(view, index, view, node);
    return true;
  }

  function focus() {
    return focusAt(focusedIndex);
  }

  function move(delta: number, horizontal = false) {
    if (!items.length) return false;
    const step = Math.abs(delta);
    const first = horizontal ? Math.floor(focusedIndex / columns) * columns : focusedIndex % columns;
    const last = horizontal
      ? Math.min(first + columns, items.length) - 1
      : first + Math.floor((items.length - 1 - first) / columns) * columns;
    let index = focusedIndex + delta;
    for (let visited = first; visited <= last; visited += step, index += delta) {
      if (index < first || index > last) {
        if (!looping) break;
        index = delta < 0 ? last : first;
      }
      if (index === focusedIndex) break;
      if (focusAt(index)) return true;
    }
    return false;
  }

  function scrollToIndex(index: number, options?: { noFocus?: boolean }) {
    if (!view || !items.length) return;
    focusedIndex = clamp(index, 0, items.length - 1);
    if (!options?.noFocus) queueMicrotask(focus);
  }

  $effect(() => {
    const node = view;
    const length = items.length;
    const index = selected;
    if (!node || !length) return;
    untrack(() => {
      if (index !== undefined && index >= 0 && index < length && index !== focusedIndex) {
        focusedIndex = index;
        focus();
      } else {
        focusedIndex = clamp(focusedIndex, 0, length - 1);
        if (hasFocus(node)) queueMicrotask(focus);
      }
    });
  });
</script>

<View
  {...props}
  ref={setRef}
  transition={{ y: true }}
  height={height * rows}
  {scrollToIndex}
  onUp={chainFunctions(onUp, () => move(-columns))}
  onDown={chainFunctions(onDown, () => move(columns))}
  onLeft={chainFunctions(onLeft, () => move(-1, true))}
  onRight={chainFunctions(onRight, () => move(1, true))}
  onFocus={chainFunctions(onFocus, focus)}
  strictBounds={false}
  y={scrollY}
>
  {#each items as item, index}
    {@render children({ item, index, width: itemWidth, height: itemHeight, x: index % columns * width, y: Math.floor(index / columns) * height })}
  {/each}
</View>
