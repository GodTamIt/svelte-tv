// SPDX-License-Identifier: Apache-2.0

import { createRenderer } from "svelte/renderer";
import type { INode } from "./engine/index.js";
import { ElementNode, enqueueDelete } from "./core/elementNode.js";
import { TextNode } from "./core/nodeTypes.js";
import { isElementText } from "./core/utils.js";
import { sceneTransition, type TransitionSource } from "./transition/runtime.js";
import { SceneProps } from "./sceneProps.js";
import type { DOMNode } from "./core/dom-renderer/domRenderer.js";
import type {} from "./elements.js";

type SceneChild = ElementNode | TextNode | SceneComment;
type SceneParent = ElementNode | SceneFragment;
interface SceneFragment { children: SceneChild[] }
interface SceneComment { data: string }

type SceneNodes = {
  fragment: SceneFragment;
  element: ElementNode;
  text: TextNode;
  comment: SceneComment;
};

// Svelte needs its comments and text in sibling order; focus and layout must
// never see the comments (or the text outside a scene text element).
const sceneChildren = new WeakMap<ElementNode, SceneChild[]>();
const parents = new WeakMap<SceneChild, SceneParent>();
const attributes = new WeakMap<ElementNode, Map<string, unknown>>();
const forwardedProps = new WeakMap<ElementNode, Record<string, unknown>>();

function children(parent: SceneParent): SceneChild[] {
  if (!(parent instanceof ElementNode)) return parent.children;
  let list = sceneChildren.get(parent);
  if (!list) sceneChildren.set(parent, list = []);
  return list;
}

function participates(parent: ElementNode, child: SceneChild): child is ElementNode | TextNode {
  return isElementText(parent) ? child instanceof TextNode : child instanceof ElementNode;
}

function updateText(node: ElementNode) {
  if (isElementText(node)) {
    const explicit = attributes.get(node)?.get("text");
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
    for (const child of pending) parents.delete(child);
    if (anchor !== null && parents.get(anchor) !== parent) anchor = null;
    for (const child of pending) insert(parent, child, anchor);
    return;
  }
  if (node === anchor) return;

  const previous = parents.get(node);
  if (previous) {
    const list = children(previous);
    list.splice(list.indexOf(node), 1);
  }

  const list = children(parent);
  const end = list.length;
  const index = anchor === null ? -1 : list[end - 1] === anchor ? end - 1 : list.indexOf(anchor);
  const position = index < 0 ? end : index;
  list.splice(position, 0, node);
  parents.set(node, parent);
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
  const parent = parents.get(node);
  if (!parent) return;
  const list = children(parent);
  list.splice(list.indexOf(node), 1);
  parents.delete(node);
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
const listeners = new WeakMap<ElementNode, Map<string, Listeners>>();

function writeProperty(node: ElementNode, key: string, value: unknown) {
  const slot = listeners.get(node)?.get(key);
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
  if (!attributes.get(node)?.delete(key)) return;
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
  let props = attributes.get(node);
  if (!props) attributes.set(node, props = new Map());
  props.set(key, value);
  if (key === "__proto__" || (key === "style" && typeof value === "string")) return;
  writeProperty(node, key, value);
}

// Svelte spreads stringify style objects and discard event return values.
function setSceneProps(node: ElementNode, next: Record<string, unknown>) {
  const previous = forwardedProps.get(node);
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
  forwardedProps.set(node, next);
}

export default createRenderer<SceneNodes>({
  createFragment: () => ({ children: [] }),
  createElement: (name) => new ElementNode(name),
  createText: (data) => new TextNode(data),
  createComment: (data) => ({ data }),
  getNodeType(node) {
    if (node instanceof ElementNode) return "element";
    if (node instanceof TextNode) return "text";
    return "children" in node ? "fragment" : "comment";
  },
  getText: (node) => node instanceof TextNode ? node.text : node.data,
  setText(node, text) {
    node.text = text;
    const parent = parents.get(node);
    if (parent instanceof ElementNode) updateText(parent);
  },
  getAttribute(node, key) {
    const value = attributes.get(node)?.get(sceneKey(key));
    return value == null ? null : String(value);
  },
  hasAttribute: (node, key) => attributes.get(node)?.has(sceneKey(key)) ?? false,
  setAttribute,
  removeAttribute,
  getFirstChild: (parent) => children(parent)[0] ?? null,
  getLastChild(parent) {
    const list = children(parent);
    return list[list.length - 1] ?? null;
  },
  getNextSibling(node) {
    const parent = parents.get(node);
    if (!parent) return null;
    const list = children(parent);
    return list[list.indexOf(node) + 1] ?? null;
  },
  getParent: (node) => parents.get(node) ?? null,
  insert,
  remove,
  addEventListener(target, type, handler: Handler, options) {
    const key = handlerKey(type, options);
    let events = listeners.get(target);
    if (!events) listeners.set(target, events = new Map());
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
    const events = listeners.get(target);
    const entry = events?.get(key);
    if (!entry?.handlers.delete(handler) || entry.handlers.size !== 0) return;
    events!.delete(key);
    target[key] = entry.property;
  },
});
