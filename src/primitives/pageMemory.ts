// SPDX-License-Identifier: BSD-2-Clause

import { activeElement } from "../core/activeElement.js";
import { Config } from "../core/config.js";
import { onSceneSettled, type ElementNode } from "../core/elementNode.js";
import { keyPressCount } from "../core/focusManager.js";

/** One step down from a page to the node that held focus. */
interface Step {
  /** The child focus went through. */
  index: number;
  /** A virtual list's data index for that child; its window may not hold it yet. */
  cursor?: number;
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

const isList = (node: ElementNode): node is List => typeof node.selected === "number";
const axis = (list: ElementNode) => (list.flexDirection === "column" ? "y" : "x");

/**
 * Records where focus is inside `page`, and how far each list above it is
 * scrolled, for {@link restorePage} under the same key. Focus elsewhere, such
 * as in a nav outside the page, forgets the page's place.
 */
export function rememberPage(page: ElementNode, key: string): void {
  places.delete(key);
  const steps: Step[] = [];
  let child = activeElement();
  for (let parent = child?.parent; child && parent; child = parent, parent = parent.parent) {
    const index = parent.children.indexOf(child);
    if (index === -1) return;
    const step: Step = { index };
    if (isList(parent)) {
      if (parent.cursor !== undefined) step.cursor = parent.cursor;
      else step.offset = parent[axis(parent)];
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
 * to where it was, and focus follows as deep as the content reaches. Stops
 * once focus is back, the viewer presses a key, or the returned function is
 * called.
 */
export function restorePage(page: ElementNode, key: string): () => void {
  const steps = places.get(key);
  if (!steps) return () => {};
  const presses = keyPressCount();
  const requested = new WeakSet<ElementNode>();
  let reached = -1;

  function attempt() {
    if (keyPressCount() !== presses || page.destroyed) return stop();
    let node = page;
    let depth = 0;
    for (const step of steps!) {
      let child: ElementNode | undefined;
      if (isList(node) && step.cursor !== undefined && node.scrollToIndex) {
        // A virtual list builds the window around its cursor first.
        if (node.cursor !== step.cursor) {
          if (!requested.has(node)) {
            requested.add(node);
            node.scrollToIndex(step.cursor, { noFocus: true });
          }
          break;
        }
        child = node.children[node.selected] as ElementNode | undefined;
      } else {
        child = node.children[step.index] as ElementNode | undefined;
      }
      if (!child) break;
      node = child;
      depth++;
    }
    if (depth <= reached) return;
    reached = depth;
    // Returning is not a move the viewer should watch.
    const animations = Config.animationsEnabled;
    Config.animationsEnabled = false;
    try {
      node.setFocus();
      let list = page;
      for (let i = 0; i < depth; i++) {
        const { offset } = steps![i]!;
        if (offset !== undefined && isList(list)) {
          list[axis(list)] = offset;
          list._targetPosition = offset;
        }
        list = list.children[isList(list) ? list.selected : steps![i]!.index] as ElementNode;
      }
    } finally {
      Config.animationsEnabled = animations;
    }
    if (depth === steps!.length) stop();
  }

  const stop = onSceneSettled(attempt);
  return stop;
}
