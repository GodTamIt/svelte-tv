// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import type { ElementNode } from '../core/elementNode.js';

export interface KeepAliveElement {
  id: string;
  routeId?: string;
  node?: ElementNode;
  isAlive?: () => boolean;
  dispose?: () => void | Promise<void>;
  savedFocusedElement?: ElementNode;
}

export const keepAliveElements = new Map<string, KeepAliveElement>();
export const keepAliveRouteElements = new Map<string, KeepAliveElement>();
const sceneRoots = new WeakMap<KeepAliveElement, ElementNode>();

interface SceneDisposals {
  pending: Set<Promise<void>>;
  closing?: boolean;
  failure?: { reason: unknown };
}

const sceneDisposals = new WeakMap<ElementNode, SceneDisposals>();

function disposalsFor(root: ElementNode) {
  let scene = sceneDisposals.get(root);
  if (!scene) sceneDisposals.set(root, scene = { pending: new Set() });
  return scene;
}

export function beginSceneKeepAliveDisposal(root: ElementNode) {
  disposalsFor(root).closing = true;
}

export function storeSceneKeepAlive(map: Map<string, KeepAliveElement>, root: ElementNode, entry: KeepAliveElement) {
  sceneRoots.set(entry, root);
  map.set(entry.id, entry);
}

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
  const disposal = current.dispose?.();
  if (!disposal) return;

  const root = sceneRoots.get(current);
  const scene = root && disposalsFor(root);
  const settled = Promise.resolve(disposal).then(undefined, (reason: unknown) => {
    if (scene?.closing) scene.failure ??= { reason };
    else console.error(`KeepAlive disposal failed for "${id}":`, reason);
  }).finally(() => { scene?.pending.delete(settled); });
  scene?.pending.add(settled);
}

export async function disposeSceneKeepAlive(root: ElementNode) {
  const scene = disposalsFor(root);
  for (const map of [keepAliveElements, keepAliveRouteElements]) {
    for (const [id, entry] of map) {
      if (sceneRoots.get(entry) !== root) continue;
      try { remove(map, id); } catch (reason) { scene.failure ??= { reason }; }
    }
  }
  while (scene.pending.size) await Promise.all(scene.pending);
  sceneDisposals.delete(root);
  if (scene.failure) throw scene.failure.reason;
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
