// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import { untrack } from "svelte";
import { getElementScreenRect, isFocused, type ElementNode, type Rect } from "../../core/index.js";
import { activeElement } from "../../core/activeElement.js";
import type { KeyHandler, ForwardFocusHandler } from "../../core/focusKeyTypes.js";
import type { NavigableElement, OnSelectedChanged } from "../types.js";

export const defaultTransitionBack = { x: { duration: 180, easing: "cubic-bezier(0.4, 0, 0.2, 1)" } };
export const defaultTransitionForward = { x: { duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" } };
export const defaultTransitionDown = { y: { duration: 300, easing: "cubic-bezier(0.2, 1, 0.8, 1)" } };
export const defaultTransitionUp = { y: { duration: 300, easing: "cubic-bezier(0.3, 0, 0.2, 1)" } };

export const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);
export const mod = (value: number, size: number): number => size ? ((value % size) + size) % size : 0;

function findFocusable(element: NavigableElement, from = 0, delta = 1): number {
  const { children, wrap } = element;
  const length = children.length;
  let index = from;
  for (let visited = 0; visited < length; visited++, index += delta) {
    if (index < 0 || index >= length) {
      if (!wrap) break;
      index = mod(index, length);
    }
    if (children[index] && !children[index]?.skipFocus) return index;
  }
  return -1;
}

function selectChild(element: NavigableElement, index: number): boolean {
  const child = element.children[index];
  if (!child || child.skipFocus) {
    element.selected = -1;
    return false;
  }
  const previous = element.selected;
  element.selected = index;
  if (!isFocused(child)) child.setFocus();
  element.onSelectedChanged?.(index, element, child as ElementNode, previous);
  return true;
}

/** @deprecated Use navigableForwardFocus instead. */
export function onGridFocus(_?: OnSelectedChanged): ForwardFocusHandler {
  return navigableForwardFocus;
}

export const navigableForwardFocus: ForwardFocusHandler = function () {
  if (!this.children.length) return false;
  const element = this as NavigableElement;
  const index = clamp(element.selected || 0, 0, this.children.length - 1);
  let focusable = findFocusable(element, index);
  // Shrunk data can leave the selection on a trailing skipFocus tile.
  if (focusable === -1) focusable = findFocusable(element, index, -1);
  return selectChild(element, focusable);
};

const transitions = new WeakMap<ElementNode, { base: object; merged: object }>();
const directions = { up: "transitionUp", down: "transitionDown", left: "transitionLeft", right: "transitionRight" } as const;

export function handleNavigation(direction: keyof typeof directions): KeyHandler {
  return function () {
    const element = this as NavigableElement;
    const directional = element[directions[direction]];
    if (directional) {
      const current = element.transition;
      const previous = transitions.get(element);
      const base = previous && current === previous.merged ? previous.base : current;
      const merged = { ...(directional as object), ...(typeof base === "object" && base) };
      element.transition = merged;
      transitions.set(element, { base: typeof base === "object" && base || {}, merged });
    }
    return moveSelection(element, direction === "up" || direction === "left" ? -1 : 1);
  };
}

export function getNavigationDirection(event: KeyboardEvent, mappedEvent?: string) {
  if (mappedEvent !== undefined) {
    if (mappedEvent === "Left" || mappedEvent === "Right" || mappedEvent === "Up" || mappedEvent === "Down") return mappedEvent;
    return undefined;
  }
  switch (event.key) {
    case "ArrowLeft": return "Left";
    case "ArrowRight": return "Right";
    case "ArrowUp": return "Up";
    case "ArrowDown": return "Down";
  }
}

export const navigableHandleNavigation: KeyHandler = function (event, _target, _handler, mappedEvent) {
  const direction = getNavigationDirection(event, mappedEvent);
  if (!direction) return false;
  return moveSelection(this as NavigableElement, direction === "Up" || direction === "Left" ? -1 : 1);
};

export function moveSelection(element: NavigableElement, delta: number): boolean {
  if (!delta) return false;
  const previous = element.children[element.selected];
  let index = findFocusable(element, element.selected + delta, delta);
  if (index === -1) {
    if (!previous || previous.skipFocus || isFocused(previous)) return false;
    index = element.selected;
  }
  const child = element.children[index]!;
  if (element.plinko && previous) {
    child.selected = Math.min(previous.selected || 0, child.children.length - 1);
  }
  return selectChild(element, index);
}

function distance(a: Rect, b: Rect): number {
  const dx = a.x + a.width / 2 - (b.x + b.width / 2);
  const dy = a.y + a.height / 2 - (b.y + b.height / 2);
  return dx * dx + dy * dy;
}

export const spatialForwardFocus: ForwardFocusHandler = function () {
  const element = this as NavigableElement;
  const previous = untrack(activeElement);
  if (previous) {
    const origin = getElementScreenRect(previous);
    const parent = getElementScreenRect(element);
    const rect = { x: 0, y: 0, width: 0, height: 0 };
    let closest = -1;
    let best = Infinity;
    element.children.forEach((child, index) => {
      if (child.skipFocus) return;
      getElementScreenRect(child, element, rect);
      rect.x += parent.x;
      rect.y += parent.y;
      const score = distance(origin, rect);
      if (score < best) {
        best = score;
        closest = index;
      }
    });
    if (closest !== -1) return selectChild(element, closest);
  }
  return selectChild(element, findFocusable(element));
};

export const spatialHandleNavigation: KeyHandler = function (event, _target, _handler, mappedEvent) {
  const direction = getNavigationDirection(event, mappedEvent);
  if (!direction) return false;
  const element = this as NavigableElement;
  const { children, selected } = element;
  const previous = children[selected];
  if (!previous) return selectChild(element, findFocusable(element));
  const axis = direction === "Left" || direction === "Right" ? "x" : "y";
  const delta = direction === "Left" || direction === "Up" ? -1 : 1;
  const flex = this.flexDirection === "column" ? "y" : "x";
  const cross = flex === "x" ? "y" : "x";
  let closest = -1;
  let best = Infinity;
  for (let index = selected + delta; index >= 0 && index < children.length; index += delta) {
    const child = children[index]!;
    if (child.skipFocus) continue;
    if (axis === flex) {
      if (child[cross] !== previous[cross]) break;
      return selectChild(element, index);
    }
    if (child[cross] === previous[cross]) continue;
    const score = Math.abs(child[flex] - previous[flex]);
    if (score >= best) break;
    best = score;
    closest = index;
  }
  return closest !== -1 && selectChild(element, closest);
};
