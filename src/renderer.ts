// SPDX-License-Identifier: Apache-2.0

import { createRenderer } from "svelte/renderer";
import type { INode } from "./engine/index.js";
import { ElementNode, enqueueDelete } from "./core/elementNode.js";
import { TextNode } from "./core/nodeTypes.js";
import { isElementText } from "./core/utils.js";
import { sceneTransition, type TransitionSource } from "./transition/runtime.js";
import { SceneProps } from "./sceneProps.svelte.js";
import type { DOMNode } from "./core/dom-renderer/domRenderer.js";
import type {} from "./elements.js";

type SceneChild = ElementNode | TextNode | SceneComment;
type SceneParent = ElementNode | SceneFragment;
interface SceneFragment { children: SceneChild[]; _sceneParent: undefined }
interface SceneComment { data: string; _sceneParent: SceneParent | undefined }

type SceneNodes = {
  fragment: SceneFragment;
  element: ElementNode;
  text: TextNode;
  comment: SceneComment;
};

// Svelte needs its comments and text in sibling order; focus and layout must
// never see the comments (or the text outside a scene text element). What
// the renderer keeps for a node is in the node's own `_scene*` fields, not
// WeakMaps: their lookups were nearly half of inserting a node on a Google TV.

function children(parent: SceneParent): SceneChild[] {
  if (!(parent instanceof ElementNode)) return parent.children;
  return (parent._sceneChildren ??= []) as SceneChild[];
}

function parentOf(node: SceneChild | SceneFragment): SceneParent | undefined {
  return node._sceneParent as SceneParent | undefined;
}

function attributesOf(node: ElementNode): Map<string, unknown> | undefined {
  return node._sceneAttributes;
}

function participates(parent: ElementNode, child: SceneChild): child is ElementNode | TextNode {
  return isElementText(parent) ? child instanceof TextNode : child instanceof ElementNode;
}

function updateText(node: ElementNode) {
  if (isElementText(node)) {
    const explicit = attributesOf(node)?.get("text");
    node.text = explicit == null ? node.getText() : String(explicit);
  }
}

function reorderRendered(parent: ElementNode, node: ElementNode, before: ElementNode | null) {
  const host = parent.lng;
  if ("insertBefore" in host && typeof host.insertBefore === "function") {
    host.insertBefore(node.lng as INode, before ? before.lng as INode : null);
  } else {
    const div = (node.lng as DOMNode).div;
    const container = (host as DOMNode).div;
    if (container && div) container.insertBefore(div, (before?.lng as DOMNode | undefined)?.div ?? null);
  }
}

function insert(parent: SceneParent, node: SceneChild | SceneFragment, anchor: SceneChild | null) {
  if ("children" in node && !(node instanceof ElementNode)) {
    if (node === parent) return;
    const pending = node.children;
    node.children = [];
    // Rendering a child can run user callbacks. Empty the source before attaching any child.
    for (const child of pending) child._sceneParent = undefined;
    if (anchor !== null && parentOf(anchor) !== parent) anchor = null;
    for (const child of pending) insert(parent, child, anchor);
    return;
  }
  if (node === anchor) return;

  const previous = parentOf(node);
  if (previous) {
    const list = children(previous);
    list.splice(list.indexOf(node), 1);
  }

  const list = children(parent);
  const end = list.length;
  const index = anchor === null ? -1 : list[end - 1] === anchor ? end - 1 : list.indexOf(anchor);
  const position = index < 0 ? end : index;
  list.splice(position, 0, node);
  node._sceneParent = parent;
  if (node instanceof ElementNode && node._queueDelete !== undefined && node._queueDelete < 0) {
    enqueueDelete(node, 1);
  }

  if (parent instanceof ElementNode && participates(parent, node)) {
    let before: ElementNode | TextNode | null = null;
    for (let i = position + 1; i < list.length; i++) {
      const next = list[i]!;
      if (participates(parent, next)) {
        before = next;
        break;
      }
    }
    // Removal keeps the backend node attached until the delete queue flushes.
    const alreadyInHost = node instanceof ElementNode && node.rendered && node.lng.parent === parent.lng;
    const moved = previous === parent && node instanceof ElementNode && node.rendered;
    parent.insertChild(node, before);
    if (node instanceof ElementNode && parent.rendered) {
      if (!moved) node.render(true);
      if (before instanceof ElementNode || alreadyInHost) {
        reorderRendered(parent, node, before instanceof ElementNode ? before : null);
      }
    }
    updateText(parent);
  } else {
    if (previous instanceof ElementNode && participates(previous, node)) {
      previous.removeChild(node);
      node.parent = undefined;
    }
    if (node instanceof ElementNode) node._parkRendered();
  }

  if (previous instanceof ElementNode && previous !== parent && node instanceof TextNode) {
    updateText(previous);
  }
}

function remove(node: SceneChild) {
  const parent = parentOf(node);
  if (!parent) return;
  const list = children(parent);
  list.splice(list.indexOf(node), 1);
  node._sceneParent = undefined;
  if (parent instanceof ElementNode && participates(parent, node)) {
    parent.removeChild(node);
    node.parent = undefined;
    if (node instanceof TextNode) updateText(parent);
  }
  if (node instanceof ElementNode && node.rendered) enqueueDelete(node, -1);
}

type Handler = (this: ElementNode, ...args: unknown[]) => unknown;
interface Listeners {
  property: unknown;
  handlers: Set<Handler>;
}

function writeProperty(node: ElementNode, key: string, value: unknown) {
  const slot = node._sceneListeners?.get(key);
  if (slot) slot.property = value;
  else node[key] = value;
}

function handlerKey(type: string, options?: boolean | { capture?: boolean }) {
  const capture = typeof options === "boolean" ? options : options?.capture;
  return (capture ? "onCapture" : "on") + type.charAt(0).toUpperCase() + type.slice(1);
}

// `scenePreprocess()` renames scene handler attributes so Svelte assigns them
// instead of wrapping them as listeners, and turns transition directives into
// attributes; see src/build/sceneMarkup.js.
const SCENE_PREFIX = "scene-";

function sceneKey(key: string) {
  return key.startsWith(SCENE_PREFIX) ? key.slice(SCENE_PREFIX.length) : key;
}

function removeAttribute(node: ElementNode, key: string) {
  key = sceneKey(key);
  if (key === "_sceneProps") {
    setSceneProps(node, {});
    return;
  }
  if (!attributesOf(node)?.delete(key)) return;
  if (key === "text" && isElementText(node)) updateText(node);
  else if (key === "effects" || key === "__proto__") return;
  else if (key === "states") writeProperty(node, key, []);
  else writeProperty(node, key, undefined);
}

function setAttribute(node: ElementNode, key: string, value: unknown) {
  key = sceneKey(key);
  if (key === "_sceneProps") {
    if (value instanceof SceneProps) value.connect(node, (name, prop) => setAttribute(node, name, prop), (name) => removeAttribute(node, name));
    else setSceneProps(node, value as Record<string, unknown>);
    return;
  }
  if (key.startsWith("transition-")) {
    if (typeof value === "function") sceneTransition(node, key, value as TransitionSource);
    return;
  }
  if (value == null) {
    removeAttribute(node, key);
    return;
  }
  const props = (node._sceneAttributes ??= new Map());
  props.set(key, value);
  if (key === "__proto__" || (key === "style" && typeof value === "string")) return;
  writeProperty(node, key, value);
}

// Svelte spreads stringify style objects and discard event return values.
function setSceneProps(node: ElementNode, next: Record<string, unknown>) {
  const previous = node._sceneForwarded;
  if (previous) {
    for (const key of Object.keys(previous)) {
      if (!Object.prototype.hasOwnProperty.call(next, key)) removeAttribute(node, key);
    }
  }
  for (const key of Object.keys(next)) {
    if (key !== "_sceneProps" && !Object.is(previous?.[key], next[key])) {
      setAttribute(node, key, next[key]);
    }
  }
  node._sceneForwarded = next;
}

export default createRenderer<SceneNodes>({
  createFragment: () => ({ children: [], _sceneParent: undefined }),
  createElement: (name) => new ElementNode(name),
  createText: (data) => new TextNode(data),
  createComment: (data) => ({ data, _sceneParent: undefined }),
  getNodeType(node) {
    if (node instanceof ElementNode) return "element";
    if (node instanceof TextNode) return "text";
    return "children" in node ? "fragment" : "comment";
  },
  getText: (node) => node instanceof TextNode ? node.text : node.data,
  setText(node, text) {
    node.text = text;
    const parent = parentOf(node);
    if (parent instanceof ElementNode) updateText(parent);
  },
  getAttribute(node, key) {
    const value = attributesOf(node)?.get(sceneKey(key));
    return value == null ? null : String(value);
  },
  hasAttribute: (node, key) => attributesOf(node)?.has(sceneKey(key)) ?? false,
  setAttribute,
  removeAttribute,
  getFirstChild: (parent) => children(parent)[0] ?? null,
  getLastChild(parent) {
    const list = children(parent);
    return list[list.length - 1] ?? null;
  },
  getNextSibling(node) {
    const parent = parentOf(node);
    if (!parent) return null;
    const list = children(parent);
    return list[list.indexOf(node) + 1] ?? null;
  },
  getParent: (node) => parentOf(node) ?? null,
  insert,
  remove,
  addEventListener(target, type, handler: Handler, options) {
    const key = handlerKey(type, options);
    const events = (target._sceneListeners ??= new Map());
    let entry = events.get(key);
    if (!entry) {
      const slot: Listeners = { property: target[key], handlers: new Set() };
      events.set(key, entry = slot);
      target[key] = function (this: ElementNode, ...args: unknown[]) {
        let result: unknown;
        if (typeof slot.property === "function") {
          result = slot.property.apply(this, args);
          if (result === true) return result;
        }
        for (const listener of slot.handlers) {
          result = listener.apply(this, args);
          if (result === true) return result;
        }
        return result;
      };
    }
    entry.handlers.add(handler);
  },
  removeEventListener(target, type, handler: Handler, options) {
    const key = handlerKey(type, options);
    const events = target._sceneListeners;
    const entry = events?.get(key);
    if (!entry?.handlers.delete(handler) || entry.handlers.size !== 0) return;
    events!.delete(key);
    target[key] = entry.property;
  },
});
