// SPDX-License-Identifier: BSD-2-Clause

import { activeElement } from "../core/activeElement.js";
import { Config } from "../core/config.js";
import { onSceneSettled, type ElementNode } from "../core/elementNode.js";
import { keyPressCount } from "../core/focusManager.js";
import { virtualItemWindows, windowItemIndex, type ItemKey, type ItemKeys } from "../navigation/utils/virtualItemKeys.js";

/** One step down from a page to the node that held focus. */
interface Step {
  /** The child focus went through. */
  index: number;
  id?: string;
  /** A virtual list's data index for that child; its window may not hold it yet. */
  cursor?: number;
  key?: ItemKey;
  /** A list's scroll offset along its axis. */
  offset?: number;
}

type List = ElementNode & {
  selected: number;
  cursor?: number;
  scrollToIndex?: (index: number, options?: { noFocus?: boolean }) => void;
  _targetPosition?: number;
};

const KEPT = 50;
const places = new Map<string, Step[]>();
const restoring = new WeakMap<ElementNode, () => void>();

const isList = (node: ElementNode): node is List => typeof node.selected === "number";
const axis = (list: ElementNode) => (list.flexDirection === "column" ? "y" : "x");

function uniqueChild(parent: ElementNode, id: string): ElementNode | undefined {
  let match: ElementNode | undefined;
  for (const child of parent.children) {
    if (child.id !== id) continue;
    if (match) return;
    match = child as ElementNode;
  }
  return match;
}

/**
 * Records where focus is inside `page`, and how far each list above it is
 * scrolled, for {@link restorePage} under the same key. Focus elsewhere, such
 * as in a nav outside the page, forgets the page's place.
 */
export function rememberPage(page: ElementNode, key: string): void {
  // A new history entry can reuse the frame without detaching it.
  restoring.get(page)?.();
  places.delete(key);
  const steps: Step[] = [];
  let child = activeElement();
  for (let parent = child?.parent; child && parent; child = parent, parent = parent.parent) {
    const index = parent.children.indexOf(child);
    if (index === -1) return;
    const step: Step = { index };
    if (isList(parent) && parent.cursor !== undefined) {
      step.cursor = parent.cursor;
      const window = virtualItemWindows.get(parent);
      if (window?.keys.values.length) {
        // A scroll without focus can leave the leaf on a different mounted slot.
        step.cursor = windowItemIndex(window, index);
        step.key = window.keys.values[step.cursor];
      }
    } else {
      const id = child.id;
      if (id !== undefined && uniqueChild(parent, id)) step.id = id;
      if (isList(parent)) step.offset = parent[axis(parent)];
    }
    steps.push(step);
    if (parent === page) {
      places.set(key, steps.reverse());
      if (places.size > KEPT) places.delete(places.keys().next().value!);
      return;
    }
  }
}

/**
 * Brings a page rebuilt under `key` back to the place {@link rememberPage}
 * recorded: as its content arrives, each list on the way selects and scrolls
 * to where it was, and focus follows as deep as the content reaches. A
 * missing virtual key falls back to position while waiting for more data.
 * Restoration stops once focus is back, on key input or route change, or
 * when the returned function is called.
 */
export function restorePage(page: ElementNode, key: string): () => void {
  restoring.get(page)?.();
  const steps = places.get(key);
  if (!steps) return () => {};
  const presses = keyPressCount();
  const requested = new WeakMap<ElementNode | ItemKeys, number>();
  let reached: ElementNode[] = [];

  function attempt() {
    if (keyPressCount() !== presses || page.destroyed) return stop();
    for (let scope: ElementNode | undefined = page; scope; scope = scope.parent) {
      if (scope._suspendAutofocus) return stop();
    }
    let node = page;
    const path = [page];
    let waitingForKey = false;
    for (const step of steps!) {
      let child: ElementNode | undefined;
      if (isList(node) && step.cursor !== undefined && node.scrollToIndex) {
        let index = step.cursor;
        const { key } = step;
        const window = virtualItemWindows.get(node);
        // The cursor updates before Svelte commits the children and selected slot.
        if (window && window.cursor !== node.cursor) return;
        const keys = window?.keys;
        if (keys && key !== undefined) {
          if (!keys.values.length) break;
          const match = keys.indices.get(key);
          // A missing key may still be in an outstanding batch of data.
          waitingForKey ||= match === undefined;
          index = match ?? Math.min(index, keys.values.length - 1);
        }
        // A virtual list builds the window around its cursor first.
        if (node.cursor !== index) {
          const source = keys ?? node;
          if (requested.get(source) !== index) {
            requested.set(source, index);
            node.scrollToIndex(index, { noFocus: true });
          }
          break;
        }
        child = node.children[window?.selected ?? node.selected] as ElementNode | undefined;
      } else {
        child = (step.id === undefined ? undefined : uniqueChild(node, step.id))
          ?? node.children[step.index] as ElementNode | undefined;
      }
      if (!child) break;
      if (child._suspendAutofocus) return;
      node = child;
      path.push(node);
    }
    const depth = path.length - 1;
    if (depth === steps!.length && !waitingForKey) stop();
    if (path.length <= reached.length && path.every((node, index) => node === reached[index])) return;
    reached = path;
    // Returning is not a move the viewer should watch.
    const animations = Config.animationsEnabled;
    Config.animationsEnabled = false;
    try {
      node.setFocus();
      for (let i = 0; i < depth; i++) {
        const { index, offset } = steps![i]!;
        const list = path[i]!;
        // The old offset can hide a named child that has moved to another slot.
        if (offset !== undefined && isList(list) && list.children[index] === path[i + 1]) {
          list[axis(list)] = offset;
          list._targetPosition = offset;
        }
      }
    } finally {
      Config.animationsEnabled = animations;
    }
  }

  const unsubscribe = onSceneSettled(attempt);
  function stop() {
    unsubscribe();
    if (restoring.get(page) === stop) restoring.delete(page);
  }
  restoring.set(page, stop);
  return stop;
}
