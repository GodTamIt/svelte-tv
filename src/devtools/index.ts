// SPDX-License-Identifier: BSD-2-Clause

import { activeElement } from "../core/activeElement.js";
import type { ElementNode } from "../core/elementNode.js";
import { focusPath, getFocusHistory } from "../core/focusManager.js";
import type { ElementText } from "../core/intrinsicTypes.js";
import { NodeType, type TextNode } from "../core/nodeTypes.js";
import { isElementNode } from "../core/utils.js";

type SceneNode = ElementNode | ElementText;

export interface SceneNodeLabel {
  kind: "view" | "text";
  id: string | null;
  componentName: string | null;
  componentLocation: string | null;
}

export interface FocusNodeSnapshot extends SceneNodeLabel {
  states: string[];
  selected: number | null;
  forwardFocus: number | "handler" | null;
}

export interface SceneSnapshot extends FocusNodeSnapshot {
  rendered: boolean;
  bounds: {
    x: number | null;
    y: number | null;
    width: number | null;
    height: number | null;
  };
  alpha: number | null;
  zIndex: number | null;
  active: boolean;
  inFocusPath: boolean;
  children: (SceneSnapshot | { kind: "text-fragment" })[];
}

export interface FocusDiagnostics {
  active: FocusNodeSnapshot | null;
  path: FocusNodeSnapshot[];
  history: {
    timestamp: number;
    mappedKey: string | null;
    prev: SceneNodeLabel | null;
    next: SceneNodeLabel;
  }[];
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function label(node: SceneNode): SceneNodeLabel {
  return {
    kind: node._type === NodeType.TextNode ? "text" : "view",
    id: stringOrNull(node.id),
    componentName: stringOrNull(node.componentName),
    componentLocation: stringOrNull(node.componentLocation),
  };
}

function focusNode(node: SceneNode): FocusNodeSnapshot {
  const states: string[] = [];
  // Reading `node.states` would allocate state on an untouched node.
  if (node._states) {
    for (const state of node._states) {
      if (typeof state === "string") states.push(state);
    }
  }
  return {
    ...label(node),
    states,
    selected: numberOrNull(node.selected),
    forwardFocus:
      typeof node.forwardFocus === "function"
        ? "handler"
        : numberOrNull(node.forwardFocus),
  };
}

/** Capture the scene rooted at `root` without retaining live nodes or props. */
export function snapshotScene(root: SceneNode): SceneSnapshot {
  const active = activeElement();
  const path = new Set<SceneNode>(focusPath());
  const seen = new Set<SceneNode | TextNode>([root]);

  function visit(node: SceneNode): SceneSnapshot {
    const children: SceneSnapshot["children"] = [];
    for (const child of node.children) {
      if (seen.has(child)) continue;
      seen.add(child);
      children.push(
        child._type === NodeType.Text ? { kind: "text-fragment" } : visit(child),
      );
    }
    return {
      ...focusNode(node),
      rendered: node.rendered === true,
      bounds: {
        x: numberOrNull(node.x),
        y: numberOrNull(node.y),
        width: numberOrNull(node.width),
        height: numberOrNull(node.height),
      },
      alpha: numberOrNull(node.alpha),
      zIndex: numberOrNull(node.zIndex),
      active: node === active,
      inFocusPath: path.has(node),
      children,
    };
  }

  return visit(root);
}

/** Capture published focus, the key dispatch path (leaf first), and history. */
export function getFocusDiagnostics(): FocusDiagnostics {
  const active = activeElement();
  return {
    active: active ? focusNode(active) : null,
    path: focusPath().map(focusNode),
    history: getFocusHistory().map(({ timestamp, mappedKey, prev, next }) => ({
      timestamp,
      mappedKey: stringOrNull(mappedKey),
      prev: prev ? label(prev) : null,
      next: label(next),
    })),
  };
}

/** Resolve the nearest inspector-linked DOM ancestor, without installing a listener. */
export function findSceneNode(target: HTMLElement | null): ElementNode | null {
  let current = target;
  while (current) {
    if (isElementNode(current.element)) return current.element;
    current = current.parentElement;
  }
  return null;
}
