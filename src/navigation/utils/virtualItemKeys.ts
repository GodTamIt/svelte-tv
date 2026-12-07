// SPDX-License-Identifier: BSD-2-Clause

import { tick } from "svelte";
import { activeElement } from "../../core/activeElement.js";
import { afterLayout, type ElementNode } from "../../core/elementNode.js";
import { mod } from "./handleNavigation.js";

export type ItemKey = string | number;

export interface ItemKeys {
  values: ItemKey[];
  indices: Map<ItemKey, number>;
}

interface ItemWindow {
  keys: ItemKeys;
  cursor: number;
  selected: number;
}

export const virtualItemWindows = new WeakMap<ElementNode, ItemWindow>();

export function commitItemWindow(node: ElementNode, keys: ItemKeys | undefined, cursor: number, selected: number) {
  if (keys) virtualItemWindows.set(node, { keys, cursor, selected });
  else virtualItemWindows.delete(node);
}

export function windowItemIndex(window: ItemWindow, slot: number): number {
  return mod(window.cursor + slot - window.selected, window.keys.values.length);
}

export function afterItemWindowLayout(settle: () => void) {
  // An already queued scene pass can run before Svelte mounts the window.
  // Queue another pass even if the data only changed outside the window.
  void tick().then(() => afterLayout(settle));
}

export function indexItemKeys<T>(items: readonly T[], getKey?: (item: T) => ItemKey): ItemKeys | undefined {
  if (!getKey) return;
  const indices = new Map<ItemKey, number>();
  const values = items.map((item, index) => {
    const key = getKey(item);
    indices.set(key, index);
    return key;
  });
  return { values, indices };
}

export function retainItemIndex(node: ElementNode, index: number, previous?: ItemKeys, next?: ItemKeys): number {
  if (!next || previous === next) return index;
  const window = virtualItemWindows.get(node);
  if (window?.keys.values.length) {
    for (let child = activeElement(); child?.parent; child = child.parent) {
      if (child.parent !== node) continue;
      const slot = node.children.indexOf(child);
      if (slot !== -1) {
        index = windowItemIndex(window, slot);
        previous = window.keys;
      }
      break;
    }
  }
  const key = previous?.values[index];
  return key === undefined ? index : next.indices.get(key) ?? index;
}
