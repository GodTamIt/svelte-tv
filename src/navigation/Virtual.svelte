<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->

<script lang="ts" generics="T">
  import { tick, untrack } from "svelte";
  import View from "../View.svelte";
  import { Config, ElementNode, hasFocus, type IAnimationController } from "../core/index.js";
  import type { NavigableElement, OnSelectedChanged, VirtualProps } from "./types.js";
  import { columnStyles, rowStyles } from "./utils/axis.js";
  import { chainFunctions } from "./utils/chainFunctions.js";
  import {
    clamp, defaultTransitionBack, defaultTransitionDown, defaultTransitionForward,
    defaultTransitionUp, handleNavigation, mod, navigableForwardFocus,
  } from "./utils/handleNavigation.js";
  import { emptyWindow, virtualWindow, type VirtualWindow } from "./utils/virtualWindow.js";

  let {
    axis = "x", each, displaySize, bufferSize, scrollIndex = 0, scroll = "auto",
    wrap, skipInitialWrap, onEndReached, onEndReachedThreshold, debugInfo,
    factorScale: _factorScale, uniformSize = true, style, selected, ref, children,
    onSelectedChanged, onLayout, onLeft, onRight, onUp, onDown, ...props
  }: VirtualProps<T> & { axis?: "x" | "y" } = $props();

  let view = $state.raw<NavigableElement>();
  let wrapUnlocked = $state(untrack(() => !(skipInitialWrap && wrap && !selected)));
  const effectiveWrap = $derived(Boolean(wrap && wrapUnlocked));
  const noItems: readonly T[] = [];
  const items = $derived(each || noItems);
  const visible = $derived(Math.max(1, displaySize));
  const buffer = $derived(Math.max(1, bufferSize || 2));
  const initialWindow = untrack(() => compute(emptyWindow, selected ?? 0));
  let window = $state.raw(initialWindow);
  let renderedItems = $state.raw(untrack(() => items));
  const start = $derived(window.start);
  const length = $derived(window.length);
  const itemCount = $derived(renderedItems.length);
  const indices = $derived(Array.from({ length }, (_, slot) => mod(start + slot, itemCount)));

  let layoutPending = true;
  let origin: number | undefined;
  let targetPosition: number | undefined;
  let cachedSize: number | undefined;
  let animation: IAnimationController | undefined;
  let lastNavTime = 0;
  let revision = 0;
  // Apply `selected` when it changes, not on every data change: appending a
  // page would otherwise send the cursor back to the prop's first value.
  let appliedSelected: number | undefined;

  const left = handleNavigation("left");
  const right = handleNavigation("right");
  const up = handleNavigation("up");
  const down = handleNavigation("down");

  function compute(previous: VirtualWindow, index: number, delta = 0) {
    const total = items.length;
    const cursor = clamp(index, 0, Math.max(0, total - 1));
    return virtualWindow(previous, cursor, delta, total, visible, buffer, scrollIndex, scroll, effectiveWrap);
  }

  function setRef(node: ElementNode) {
    view = node as NavigableElement;
    view.cursor = window.cursor;
    ref?.(node);
  }

  function applyWindow(element: NavigableElement, next: VirtualWindow) {
    if (next.start !== window.start || next.length !== window.length) layoutPending = true;
    // The window and its source must change together when data shrinks.
    renderedItems = items;
    window = next;
    element.cursor = next.cursor;
    if (debugInfo) console.log("[Virtual]", next);
    return ++revision;
  }

  function layout(this: ElementNode, node: ElementNode) {
    layoutPending = false;
    cachedSize = undefined;
    onLayout?.call(this, node);
  }

  function slotSize(element: ElementNode, child: ElementNode) {
    if (uniformSize && cachedSize !== undefined) return cachedSize;
    const size = child[axis === "x" ? "width" : "height"] + (element.gap || 0);
    cachedSize = size;
    return size;
  }

  const selectionChanged: OnSelectedChanged = function (index, element, active, lastIndex = 0) {
    onSelectedChanged?.call(this, index, element, active, lastIndex);
    if (index === lastIndex || items.length === 0) return;

    const total = items.length;
    const cursor = mod(window.start + index, total);
    let delta = cursor - window.cursor;
    if (effectiveWrap && Math.abs(delta) > total / 2) delta -= Math.sign(delta) * total;
    const position = (targetPosition ?? element[axis]) + active[axis];
    const next = compute(window, cursor, delta);
    const currentRevision = applyWindow(element, next);
    if (!wrapUnlocked && delta > 0) wrapUnlocked = true;

    if (onEndReachedThreshold !== undefined && cursor >= total - onEndReachedThreshold) onEndReached?.();
    if (!next.shiftBy) return;

    void tick().then(() => {
      if (element.destroyed || currentRevision !== revision) return;
      if (layoutPending) element.updateLayout();
      const child = element.children[next.selected];
      if (!(child instanceof ElementNode)) return;
      const from = position - child[axis];
      targetPosition = from + slotSize(element, child) * next.shiftBy;
      if (animation?.state === "running") animation.stop();
      if (Config.animationsEnabled) {
        element.lng[axis] = from;
        const now = performance.now();
        const settings = element.animationSettings;
        const duration = Math.min(now - lastNavTime, settings?.duration ?? 250);
        lastNavTime = now;
        animation = element.animate({ [axis]: targetPosition }, { ...settings, duration }).start();
      } else {
        element.lng[axis] = targetPosition;
      }
    });
  };

  function select(element: NavigableElement, index: number, focus: boolean) {
    const next = compute(emptyWindow, index);
    const currentRevision = applyWindow(element, next);
    void tick().then(() => {
      if (element.destroyed || currentRevision !== revision) return;
      if (layoutPending) element.updateLayout();
      origin ??= element[axis];
      const child = element.children[next.selected];
      const offset = child instanceof ElementNode && (next.shiftBy || (effectiveWrap && items.length > visible))
        ? slotSize(element, child)
        : 0;
      if (animation?.state === "running") animation.stop();
      element.lng[axis] = targetPosition = origin - offset;
      if (focus && child && !child.skipFocus) child.setFocus();
    });
  }

  function scrollToIndex(index: number, options?: { noFocus?: boolean }) {
    if (!view || !items.length) return;
    lastNavTime = performance.now();
    select(view, index, !options?.noFocus);
  }

  // The children follow the window on Svelte's next flush, and `selected`
  // must name one of them, or focus would resync the list to the old window.
  $effect(() => {
    const index = window.selected;
    untrack(() => { if (view) view.selected = index; });
  });

  $effect(() => {
    const element = view;
    const index = selected;
    items;
    visible;
    buffer;
    scrollIndex;
    scroll;
    wrap;
    if (!element) return;
    untrack(() => {
      cachedSize = undefined;
      layoutPending = true;
      const requested = index !== appliedSelected ? index : undefined;
      appliedSelected = index;
      select(element, requested ?? window.cursor, hasFocus(element));
    });
  });
</script>

<View
  transitionLeft={axis === "x" ? defaultTransitionBack : undefined}
  transitionRight={axis === "x" ? defaultTransitionForward : undefined}
  transitionUp={axis === "y" ? defaultTransitionUp : undefined}
  transitionDown={axis === "y" ? defaultTransitionDown : undefined}
  {...props}
  ref={setRef}
  wrap={effectiveWrap}
  selected={initialWindow.selected}
  {scroll}
  {scrollIndex}
  onLeft={axis === "x" ? chainFunctions(onLeft, left) : onLeft}
  onRight={axis === "x" ? chainFunctions(onRight, right) : onRight}
  onUp={axis === "y" ? chainFunctions(onUp, up) : onUp}
  onDown={axis === "y" ? chainFunctions(onDown, down) : onDown}
  forwardFocus={navigableForwardFocus}
  {scrollToIndex}
  onSelectedChanged={selectionChanged}
  onLayout={layout}
  style={{ ...(axis === "x" ? rowStyles : columnStyles), ...style }}
>
  {#each indices as index (index)}
    {@render children(renderedItems[index]!, index)}
  {/each}
</View>
