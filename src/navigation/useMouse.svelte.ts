// SPDX-License-Identifier: Apache-2.0
// Modified for Svelte TV.

import { onMount } from "svelte";
import { createSubscriber } from "svelte/reactivity";
import { Config, ElementNode, getRenderer, isElementNode, type ElementText, type TextNode } from "../core/index.js";
import { activeElement } from "../core/activeElement.js";
import { getActiveFocusScope, isFocusAllowed } from "../core/focusManager.js";
import { getRootNode } from "../mount.js";
import type { NavigableElement } from "./types.js";

type CustomState = `$${string}`;
type RenderableNode = ElementNode | ElementText | TextNode;

export interface MouseStateOptions {
  hoverState: CustomState;
  pressedState: CustomState;
}

export interface UseMouseOptions {
  customStates?: MouseStateOptions;
  /** Hit-test outside non-clipping parents. */
  respectClipping?: boolean;
}

export function addCustomStateToElement(element: RenderableNode, state: CustomState): void {
  (element as ElementNode).states?.add(state);
}

export function removeCustomStateFromElement(element: RenderableNode, state: CustomState): void {
  (element as ElementNode).states?.remove(state);
}

export function hasCustomState(element: RenderableNode, state: CustomState): boolean {
  return (element as ElementNode)._states?.has(state) ?? false;
}

let cursorVisible = false;
const subscribeToCursor = createSubscriber((update) => {
  if (typeof document === "undefined") return;
  const change = (event: Event) => {
    cursorVisible = Boolean((event as CustomEvent<{ visibility?: boolean }>).detail?.visibility);
    update();
  };
  document.addEventListener("cursorStateChange", change);
  return () => document.removeEventListener("cursorStateChange", change);
});

export function isCursorVisible(): boolean {
  subscribeToCursor();
  return cursorVisible;
}

function keyboardEvent(key: string, keyCode: number, type: string): KeyboardEvent {
  const event = new KeyboardEvent(type, { key, keyCode, bubbles: true });
  // Legacy webOS ignores the key fields in KeyboardEventInit.
  if (event.key !== key || event.keyCode !== keyCode) {
    Object.defineProperties(event, {
      key: { value: key }, keyCode: { value: keyCode }, which: { value: keyCode },
    });
  }
  return event;
}

function contains(node: ElementNode, x: number, y: number): boolean {
  const left = node.lng.absX || 0;
  const top = node.lng.absY || 0;
  return x >= left && y >= top && x <= left + (node.width || 0) && y <= top + (node.height || 0);
}

function hitPath(root: ElementNode, event: MouseEvent, respectClipping: boolean): ElementNode[] {
  const ratio = getRenderer()?.settings.deviceLogicalPixelRatio ?? 1;
  const x = event.clientX / ratio;
  const y = event.clientY / ratio;
  const path: ElementNode[] = [];
  const scope = getActiveFocusScope();
  if (scope && !isFocusAllowed(root)) {
    // Outside siblings cannot win the hit test, but clipping above the scope
    // still applies to its subtree.
    for (let parent = scope.parent; ; parent = parent.parent) {
      if (!parent || parent.alpha === 0 || parent.display === "none" || parent.skipFocus || parent.destroyed ||
        ((!respectClipping || parent.clipping) && !contains(parent, x, y))) return path;
      if (parent === root) break;
    }
    root = scope;
  }
  function visit(node: RenderableNode): boolean {
    if (!isElementNode(node) || node.alpha === 0 || node.display === "none" || node.skipFocus || node.destroyed) return false;
    const hit = contains(node, x, y);
    if (!hit && (!respectClipping || node.clipping)) return false;
    if (hit) path.push(node);
    if (respectClipping) {
      const children = node.children.map((child, index) => ({ child, index }));
      children.sort((a, b) => ((b.child as ElementNode).zIndex ?? -1) - ((a.child as ElementNode).zIndex ?? -1) || b.index - a.index);
      for (const { child } of children) if (visit(child)) return true;
    } else {
      let top: ElementNode | undefined;
      for (const child of node.children) {
        if (isElementNode(child) && child.alpha !== 0 && child.display !== "none" && !child.skipFocus && !child.destroyed && contains(child, x, y)
          && (!top || (child.zIndex ?? -1) >= (top.zIndex ?? -1))) top = child;
      }
      if (top) visit(top);
    }
    return hit;
  }
  visit(root);
  return path;
}

export function useMouse<TApp extends ElementNode = ElementNode>(
  myApp?: TApp,
  throttleBy = 100,
  options?: UseMouseOptions,
): void {
  const root = myApp ?? getRootNode();
  onMount(() => {
    if (!root || typeof window === "undefined") return;
    const states = options?.customStates;
    const respectClipping = options?.respectClipping ?? false;
    let hovered: ElementNode | undefined;
    let pressed: ElementNode | undefined;
    let moveTimer: ReturnType<typeof setTimeout> | undefined;
    let wheelTimer: ReturnType<typeof setTimeout> | undefined;
    let enterTimer: ReturnType<typeof setTimeout> | undefined;
    let enterRelease: ReturnType<typeof setTimeout> | undefined;
    let wheelAt = -Infinity;
    let position: MouseEvent;

    function dispatch(key: string, keyCode: number, type = "keydown") {
      document.body.dispatchEvent(keyboardEvent(key, keyCode, type));
    }

    function target(event: MouseEvent, accept: (node: ElementNode) => unknown, forwarding?: CustomState) {
      const path = hitPath(root!, event, respectClipping);
      let node = path.reverse().find(accept);
      while (node?.parent?.forwardStates && isFocusAllowed(node.parent) &&
        (!forwarding || hasCustomState(node.parent, forwarding))) node = node.parent;
      return node;
    }

    function clearPressed() {
      if (pressed && states) removeCustomStateFromElement(pressed, states.pressedState);
      pressed = undefined;
    }

    function clearHover() {
      if (hovered && states) removeCustomStateFromElement(hovered, states.hoverState);
      hovered = undefined;
    }

    function move(event: MouseEvent) {
      position = event;
      if (moveTimer !== undefined) return;
      moveTimer = setTimeout(() => {
        moveTimer = undefined;
        const node = target(position, (el) => el.onEnter || el.onMouseClick || el.onFocus || el[Config.focusStateKey] || (states && el[states.hoverState]));
        if (node !== hovered) clearHover();
        if (!node) return;
        hovered = node;
        // Focus moves a list's selection with it; a hover state alone must do so here.
        if (!states) {
          node.setFocus();
          return;
        }
        addCustomStateToElement(node, states.hoverState);
        const parent = node.parent as NavigableElement | undefined;
        if (!parent || !isFocusAllowed(parent)) return;
        const previous = parent.selected;
        const index = previous === undefined ? -1 : parent.children.indexOf(node);
        if (index === -1 || index === previous) return;
        parent.selected = index;
        parent.onSelectedChanged?.(index, parent, node, previous);
      }, throttleBy);
    }

    function down(event: MouseEvent) {
      clearPressed();
      if (!states) return;
      pressed = target(event, (node) => hasCustomState(node, states.hoverState), states.hoverState);
      if (pressed) addCustomStateToElement(pressed, states.pressedState);
    }

    function click(event: MouseEvent) {
      clearPressed();
      let node: ElementNode | undefined;
      if (states) {
        node = target(event, (el) => hasCustomState(el, states.hoverState), states.hoverState);
      } else {
        const ratio = getRenderer()?.settings.deviceLogicalPixelRatio ?? 1;
        const active = activeElement();
        node = active;
        while (node && isFocusAllowed(node) && (!contains(node, event.clientX / ratio, event.clientY / ratio)
          || (node !== active && !node.onMouseClick && !node.onEnter))) node = node.parent;
      }
      if (!node || !isFocusAllowed(node)) return;
      if (typeof node.onMouseClick === "function") {
        node.onMouseClick(event, node);
      } else {
        const scope = getActiveFocusScope();
        node.setFocus();
        clearTimeout(enterTimer);
        enterTimer = setTimeout(() => {
          if (getActiveFocusScope() !== scope || !isFocusAllowed(node)) return;
          dispatch("Enter", 13);
          clearTimeout(enterRelease);
          enterRelease = setTimeout(() => dispatch("Enter", 13, "keyup"), 1);
        }, 1);
      }
    }

    function wheel(event: WheelEvent) {
      const now = performance.now();
      if (now - wheelAt >= 250 && event.deltaY) {
        wheelAt = now;
        if (event.deltaY < 0) dispatch("ArrowUp", 38);
        else dispatch("ArrowDown", 40);
      }
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        dispatch("ArrowUp", 38, "keyup");
        dispatch("ArrowDown", 40, "keyup");
      }, 250);
    }

    function leave() {
      clearTimeout(moveTimer);
      moveTimer = undefined;
      clearHover();
      clearPressed();
    }

    window.addEventListener("mousemove", move);
    window.addEventListener("mousedown", down);
    window.addEventListener("mouseup", clearPressed);
    window.addEventListener("click", click);
    window.addEventListener("wheel", wheel);
    window.addEventListener("blur", leave);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mousedown", down);
      window.removeEventListener("mouseup", clearPressed);
      window.removeEventListener("click", click);
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("blur", leave);
      clearTimeout(wheelTimer);
      clearTimeout(enterTimer);
      clearTimeout(enterRelease);
      leave();
    };
  });
}
