// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import type { ElementNode } from '../core/elementNode.js';

export interface KeepAliveElement {
  id: string;
  routeId?: string;
  node?: ElementNode;
  isAlive?: () => boolean;
  dispose?: () => void;
  savedFocusedElement?: ElementNode;
}

export const keepAliveElements = new Map<string, KeepAliveElement>();
export const keepAliveRouteElements = new Map<string, KeepAliveElement>();

function store(map: Map<string, KeepAliveElement>, value: KeepAliveElement) {
  const current = map.get(value.id);
  if (current) return Object.assign(current, value);
  map.set(value.id, value);
  return value;
}

function remove(map: Map<string, KeepAliveElement>, id: string) {
  const current = map.get(id);
  if (!current) return;
  map.delete(id);
  current.dispose?.();
}

function clear(map: Map<string, KeepAliveElement>) {
  for (const id of map.keys()) remove(map, id);
}

export const storeKeepAlive = (value: KeepAliveElement) => store(keepAliveElements, value);
export const storeKeepAliveRoute = (value: KeepAliveElement) => store(keepAliveRouteElements, value);
export const removeKeepAlive = (id: string) => remove(keepAliveElements, id);
export const removeKeepAliveRouteEntry = (key: string) => remove(keepAliveRouteElements, key);
export function removeKeepAliveRoute(id: string) {
  for (const [key, entry] of keepAliveRouteElements) {
    if (key === id || entry.routeId === id) removeKeepAliveRouteEntry(key);
  }
}
export const clearKeepAlive = () => clear(keepAliveElements);
export const clearKeepAliveRoute = () => clear(keepAliveRouteElements);
export const clearKeepAliveRouteCache = clearKeepAliveRoute;
