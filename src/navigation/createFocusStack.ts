// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import { getContext, onDestroy, setContext } from 'svelte';
import type { ElementNode } from '../core/index.js';

export interface FocusStack {
  storeFocus: (element: ElementNode, prevElement?: ElementNode) => void;
  restoreFocus: () => boolean;
  clearFocusStack: () => void;
}

const key = Symbol('focus stack');

export function createFocusStack(): FocusStack {
  const stack: ElementNode[] = [];
  return {
    storeFocus(element, prevElement) {
      const node = prevElement ?? element;
      if (node) stack.push(node);
    },
    restoreFocus() {
      let node = stack.pop();
      while (node?.destroyed) node = stack.pop();
      if (!node) return false;
      node.setFocus();
      return true;
    },
    clearFocusStack() {
      stack.length = 0;
    },
  };
}

export function provideFocusStack(): void {
  setContext(key, createFocusStack());
}

export function useFocusStack(autoClear = true): FocusStack {
  const stack = getContext<FocusStack | undefined>(key);
  if (!stack) throw new Error('useFocusStack must be used within a FocusStackProvider');
  if (autoClear) onDestroy(() => setTimeout(stack.clearFocusStack, 5));
  return stack;
}
