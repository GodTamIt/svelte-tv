<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->

<script lang="ts" generics="T">
  import { tick, untrack } from "svelte";
  import View from "../View.svelte";
  import { ElementNode, hasFocus, type KeyHandler, type NodeStyles } from "../core/index.js";
  import type { NavigableElement, OnSelectedChanged, VirtualGridProps } from "./types.js";
  import { chainFunctions } from "./utils/chainFunctions.js";
  import { clamp, getNavigationDirection, moveSelection, navigableForwardFocus } from "./utils/handleNavigation.js";
  import { afterItemWindowLayout, commitItemWindow, indexItemKeys, retainItemIndex } from "./utils/virtualItemKeys.js";
  import { scrollColumn } from "./utils/withScrolling.js";

  let {
    each, getKey, columns, rows = 1, buffer = 2, selected, children, scroll = "always",
    ref, style, onLayout, onLeft, onRight, onUp, onDown, onSelectedChanged,
    onEndReached, onEndReachedThreshold, ...props
  }: VirtualGridProps<T> = $props();

  const gridStyles: NodeStyles = { display: "flex", flexWrap: "wrap", transition: { y: true } };
  const noItems: readonly T[] = [];
  const items = $derived(each || noItems);
  const itemKeys = $derived(indexItemKeys(items, getKey));
  const perRow = $derived(Math.max(1, columns));
  const bufferRows = $derived(Math.max(0, buffer));
  const visibleRows = $derived(Math.max(1, rows));
  let cursor = $state(untrack(() => clamp(selected ?? 0, 0, Math.max(0, items.length - 1))));
  let renderedItems = $state.raw(untrack(() => items));
  let renderedKeys = $state.raw(untrack(() => itemKeys));
  const row = $derived(Math.floor(cursor / perRow));
  const start = $derived(Math.max(0, row - bufferRows) * perRow);
  const end = $derived(Math.min(renderedItems.length, (row + bufferRows + visibleRows) * perRow));
  const indices = $derived(Array.from({ length: end - start }, (_, slot) => start + slot));
  const initialSelected = untrack(() => cursor - start);
  const initialRequest = untrack(() => selected);

  let view = $state.raw<NavigableElement>();
  let layoutPending = true;
  let pendingIndex: number | undefined;
  let revision = 0;
  let initialized = false;
  // Apply `selected` when it changes, not on every data change: appending a
  // page would otherwise send the cursor back to the prop's first value.
  let appliedRequest: number | undefined;

  function setRef(node: ElementNode) {
    view = node as NavigableElement;
    view.cursor = cursor;
    commitItemWindow(node, renderedKeys, cursor, cursor - start);
    ref?.(node);
  }

  function layout(this: ElementNode, node: ElementNode) {
    layoutPending = false;
    onLayout?.call(this, node);
  }

  function setCursor(element: NavigableElement, index: number) {
    const previousStart = start;
    const previousEnd = end;
    cursor = index;
    if (start !== previousStart || end !== previousEnd) layoutPending = true;
    element.cursor = index;
    return ++revision;
  }

  // The children follow the window on Svelte's next flush, and `selected`
  // must name one of them, or focus would resync the grid to the old window.
  $effect(() => {
    const current = cursor;
    const index = current - start;
    const keys = renderedKeys;
    untrack(() => {
      if (!view) return;
      view.selected = index;
      commitItemWindow(view, keys, current, index);
    });
  });

  const selectionChanged: OnSelectedChanged = function (index, element, active, lastIndex) {
    const previousStart = start;
    const previousRow = row;
    const previousY = element.y + active.y;
    const next = previousStart + index;
    if (next === cursor) return;
    const currentRevision = setCursor(element, next);
    if (previousRow === row) return;

    const correctedLast = lastIndex === undefined ? undefined : lastIndex + previousStart - start;
    if (onEndReachedThreshold !== undefined && next >= renderedItems.length - onEndReachedThreshold) onEndReached?.();

    void tick().then(() => {
      if (element.destroyed || currentRevision !== revision) return;
      if (layoutPending) element.updateLayout();
      element.lng.y = previousY - active.y;
      scrollColumn(element.selected, element, active, correctedLast);
    });
  };

  function jump(element: NavigableElement, index: number, focus: boolean, notify: boolean, initial = false, fallback = cursor) {
    if (index >= renderedItems.length && onEndReached) {
      const newRequest = pendingIndex !== index;
      pendingIndex = index;
      // Reconcile the current window without treating the fallback as fulfillment.
      index = fallback;
      notify = false;
      initial = false;
      if (newRequest) onEndReached();
    } else {
      pendingIndex = undefined;
    }
    const previous = element.selected;
    const previousRow = row;
    const currentRevision = setCursor(element, clamp(index, 0, Math.max(0, renderedItems.length - 1)));
    const keyed = renderedKeys !== undefined;
    function settle() {
      if (element.destroyed || currentRevision !== revision) return;
      if (layoutPending) element.updateLayout();
      const active = element.children[element.selected];
      if (!(active instanceof ElementNode)) return;
      if (focus && !active.skipFocus && (!keyed || !hasFocus(active))) active.setFocus();
      if (notify) onSelectedChanged?.call(element, element.selected, element, active, initial ? element.selected : previous);
      if (initial || previousRow !== row) scrollColumn(element.selected, element, active);
    }
    if (keyed) afterItemWindowLayout(settle);
    else void tick().then(settle);
  }

  const notifySelection = $derived(chainFunctions(onSelectedChanged, selectionChanged));

  function vertical(direction: -1 | 1): KeyHandler {
    return function () {
      const count = renderedItems.length;
      if (!count || (direction === -1 ? row === 0 : row === Math.floor((count - 1) / perRow))) return;
      const index = cursor + direction * perRow;
      if (index < 0 || index >= count) return;
      const element = this as NavigableElement;
      const child = element.children[index - start];
      if (!child) {
        jump(element, index, true, true);
        return true;
      }
      if (!(child instanceof ElementNode) || child.skipFocus) return;
      const previous = element.selected;
      element.selected = index - start;
      child.setFocus();
      notifySelection?.call(element, element.selected, element, child, previous);
      return true;
    };
  }

  const horizontal: KeyHandler = function (event, _target, _handler, mappedEvent) {
    const direction = getNavigationDirection(event, mappedEvent);
    if (direction !== "Left" && direction !== "Right") return false;
    const element = this as NavigableElement;
    const delta = direction === "Left" ? -1 : 1;
    const index = cursor + delta;
    if (index >= 0 && index < renderedItems.length && (index < start || index >= end)) {
      jump(element, index, true, true);
      return true;
    }
    return moveSelection(element, delta);
  };

  const up = vertical(-1);
  const down = vertical(1);

  function scrollToIndex(index: number, options?: { noFocus?: boolean }) {
    if (view) jump(view, index, !options?.noFocus && hasFocus(view), true);
  }

  $effect(() => {
    const element = view;
    const requested = selected;
    const source = items;
    const count = source.length;
    const keys = itemKeys;
    perRow;
    visibleRows;
    bufferRows;
    if (!element) return;
    untrack(() => {
      const initial = !initialized;
      initialized = true;
      const fresh = requested !== appliedRequest ? requested : undefined;
      appliedRequest = requested;
      const fallback = retainItemIndex(element, cursor, renderedKeys, keys);
      const request = fresh ?? pendingIndex;
      renderedItems = source;
      renderedKeys = keys;
      layoutPending = true;
      const focus = hasFocus(element);
      jump(element, request ?? (count ? fallback : 0),
        focus, (!initial || !focus) && request !== undefined,
        (initial && initialRequest !== undefined) || pendingIndex !== undefined, fallback);
    });
  });
</script>

<View
  {...props}
  {scroll}
  ref={setRef}
  selected={initialSelected}
  onLayout={layout}
  onLeft={chainFunctions(onLeft, horizontal)}
  onRight={chainFunctions(onRight, horizontal)}
  onUp={chainFunctions(onUp, up)}
  onDown={chainFunctions(onDown, down)}
  forwardFocus={navigableForwardFocus}
  {scrollToIndex}
  onSelectedChanged={notifySelection}
  style={{ ...gridStyles, ...style }}
>
  {#each indices as index (renderedKeys?.values[index] ?? index)}
    {@render children(renderedItems[index]!, index)}
  {/each}
</View>
