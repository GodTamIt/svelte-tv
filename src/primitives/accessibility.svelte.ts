// SPDX-License-Identifier: Apache-2.0

import { untrack } from "svelte";
import { activeElement } from "../core/activeElement.js";
import { onSceneSettled, type ElementNode } from "../core/elementNode.js";
import { getActiveFocusScope, isDestroyedFocusTarget, isFocusAllowed, isParkedFocusTarget } from "../core/focusManager.js";

export type SceneSemantics =
  | { role: "button"; label: string; pressed?: boolean; disabled?: boolean; onActivate?: () => void }
  | { role: "textbox"; label: string; readonly value?: string; masked?: boolean }
  | { role: "status"; label: string; text: string };

// Svelte's DOM Attachment type requires EventTarget; scene nodes aren't DOM nodes.
type Attachment<T> = (node: T) => void | (() => void);

export interface SceneAccessibility {
  describe(read: () => SceneSemantics): Attachment<ElementNode>;
  destroy(): void;
}

type Control = HTMLButtonElement | HTMLInputElement | HTMLDivElement;

interface Entry {
  node: ElementNode;
  control?: Control;
  onActivate?: () => void;
  stop: () => void;
}

function isVisible(node: ElementNode): boolean {
  if (!node.parent || isParkedFocusTarget(node)) return false;
  for (let current: ElementNode | undefined = node; current; current = current.parent) {
    if (!current.rendered || isDestroyedFocusTarget(current) || current.hidden || current.display === "none" || current._suspendAutofocus) return false;
  }
  return isFocusAllowed(node);
}

function isFocusableControl(control: Control): boolean {
  return control.localName !== "div" && !("disabled" in control && control.disabled);
}

function activationKey(event: KeyboardEvent): boolean {
  return event.key === "Enter" || event.key === " " || event.key === "Spacebar"
    || event.keyCode === 13 || event.keyCode === 32;
}

/**
 * Mirror described controls when the scene settles or their descriptors update.
 * Alpha-only changes that don't schedule a scene pass won't update the mirror
 * until the next such sync.
 */
export function createSceneAccessibility(target?: HTMLElement): SceneAccessibility {
  const entries = new Set<Entry>();
  let container: HTMLDivElement | undefined;
  let stopWatching: (() => void) | undefined;
  let destroyed = false;
  let movingFocus = false;

  function sync(moveFocus: boolean | Control = false) {
    if (!container) return;
    const doc = container.ownerDocument;
    const focused = activeElement();
    let first: Control | undefined;
    let active: Control | undefined;
    for (const { node, control } of entries) {
      if (!control) continue;
      const hidden = !isVisible(node);
      if (control.hidden !== hidden) control.hidden = hidden;
      if (hidden || node.skipFocus || !isFocusableControl(control)) continue;
      first ??= control;
      if (node === focused) active = control;
    }
    const tabStop = active ?? first;
    for (const { control } of entries) {
      if (!control || control.localName === "div") continue;
      const index = control === tabStop ? 0 : -1;
      if (control.tabIndex !== index) control.tabIndex = index;
    }
    const from = doc.activeElement;
    if (!active) {
      if (moveFocus === true && container.contains(from)) (from as HTMLElement).blur();
      return;
    }
    if ((moveFocus !== true && moveFocus !== active) || active === from) return;
    if (from !== doc.body && from !== doc.documentElement && !container.contains(from)) return;
    movingFocus = true;
    try {
      active.focus({ preventScroll: true });
    } finally {
      movingFocus = false;
    }
  }

  function clearEntry(entry: Entry) {
    if (entry.control?.localName === "input") (entry.control as HTMLInputElement).value = "";
    entry.control?.remove();
    entry.control = undefined;
    entry.onActivate = undefined;
  }

  function mount(parent: HTMLElement) {
    const doc = parent.ownerDocument;
    // NativeScript's canvas polyfill provides a document without native controls.
    const view = doc?.defaultView;
    if (typeof view?.HTMLButtonElement !== "function" || typeof view?.HTMLInputElement !== "function") return;
    const mirror = doc.createElement("div");
    mirror.className = "scene-accessibility";
    mirror.style.cssText = "position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; pointer-events: none;";

    function find(event: Event) {
      for (const entry of entries) if (entry.control === event.target) return entry;
    }
    function focus(event: FocusEvent) {
      if (movingFocus) return;
      const entry = find(event);
      if (entry?.control && isFocusableControl(entry.control) && !entry.node.skipFocus
        && isVisible(entry.node) && activeElement() !== entry.node) entry.node.setFocus();
    }
    function click(event: MouseEvent) {
      event.stopPropagation();
      const entry = find(event);
      if (entry?.control?.localName === "button" && !(entry.control as HTMLButtonElement).disabled
        && !entry.node.skipFocus && isVisible(entry.node)) entry.onActivate?.();
    }
    function cycleTab(from: Control, backwards: boolean) {
      const controls: Control[] = [];
      for (const { control, node } of entries) {
        if (control && isFocusableControl(control) && !node.skipFocus && isVisible(node)) controls.push(control);
      }
      if (!controls.length) return;
      const current = controls.indexOf(from);
      const next = current < 0
        ? (backwards ? controls.length - 1 : 0)
        : (current + (backwards ? -1 : 1) + controls.length) % controls.length;
      controls[next]?.focus({ preventScroll: true });
    }
    function key(event: KeyboardEvent) {
      const entry = find(event);
      if (!entry?.control) return;
      const { control } = entry;
      if (control.localName === "button" && activationKey(event)) {
        // A held Enter can outlast the opener and click its replacement.
        if (event.type === "keydown" && event.repeat) event.preventDefault();
        if (entry.onActivate) event.stopPropagation();
      } else if (event.type === "keydown" && (event.key === "Tab" || event.keyCode === 9)
        && !event.defaultPrevented && !event.altKey && !event.ctrlKey && !event.metaKey
        && control === doc.activeElement && getActiveFocusScope()) {
        event.preventDefault();
        event.stopPropagation();
        cycleTab(control, event.shiftKey);
      }
    }
    mirror.addEventListener("focusin", focus);
    mirror.addEventListener("click", click);
    mirror.addEventListener("keydown", key);
    mirror.addEventListener("keyup", key);
    parent.appendChild(mirror);
    container = mirror;

    const stopFocus = $effect.root(() => {
      $effect(() => sync(true));
    });
    const stopSettled = onSceneSettled(sync);
    stopWatching = () => {
      stopFocus();
      stopSettled();
      mirror.removeEventListener("focusin", focus);
      mirror.removeEventListener("click", click);
      mirror.removeEventListener("keydown", key);
      mirror.removeEventListener("keyup", key);
      mirror.remove();
      container = undefined;
      stopWatching = undefined;
    };
  }

  return {
    describe(read) {
      return (node) => {
        if (destroyed || typeof document === "undefined") return;
        const parent = target ?? document.body;
        if (!parent) return;
        if (!container) mount(parent);
        const mirror = container;
        if (!mirror) return;
        const entry: Entry = { node, stop: () => {} };
        entries.add(entry);
        entry.stop = $effect.root(() => {
          $effect(() => {
            const semantics = read();
            const tag = semantics.role === "button" ? "button" : semantics.role === "textbox" ? "input" : "div";
            const created = entry.control?.localName !== tag;
            if (created) {
              clearEntry(entry);
              entry.control = mirror.ownerDocument.createElement(tag);
              entry.control.hidden = true;
              mirror.appendChild(entry.control);
            }
            const control = entry.control!;
            control.setAttribute("aria-label", semantics.label);
            if (semantics.role === "button") {
              const button = control as HTMLButtonElement;
              button.type = "button";
              button.disabled = semantics.disabled ?? false;
              if (semantics.pressed === undefined) button.removeAttribute("aria-pressed");
              else button.setAttribute("aria-pressed", String(semantics.pressed));
              entry.onActivate = semantics.onActivate;
            } else if (semantics.role === "textbox") {
              const input = control as HTMLInputElement;
              input.readOnly = true;
              input.value = semantics.masked ? "" : semantics.value ?? "";
            } else {
              control.setAttribute("role", "status");
              if (control.textContent !== semantics.text) control.textContent = semantics.text;
            }
            untrack(() => sync(created && control));
          });
        });
        return () => {
          if (!entries.delete(entry)) return;
          entry.stop();
          clearEntry(entry);
          if (entries.size === 0) stopWatching?.();
          else sync();
        };
      };
    },
    destroy() {
      destroyed = true;
      for (const entry of entries) {
        entry.stop();
        clearEntry(entry);
      }
      entries.clear();
      stopWatching?.();
    },
  };
}
