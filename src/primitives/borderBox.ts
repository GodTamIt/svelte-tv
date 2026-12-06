// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import { ElementNode } from '../core/elementNode.js';
import type { NodeProps, NodeStyles } from '../core/intrinsicTypes.js';

export const BorderBoxStyle: NodeStyles = {
  alpha: 0.01,
  borderSpace: 6,
  borderRadius: 20,
  border: { color: 0xffffff, width: 2 },
  transition: { alpha: { duration: 100, easing: 'linear' } },
};

export type BorderProps = NodeProps & { borderSpace?: number };

type BorderOptions = BorderProps | boolean | undefined;

export function borderBox(node: ElementNode, options?: BorderOptions | (() => BorderOptions)) {
  const previous = node.onFocusChanged;
  let border: ElementNode | undefined;
  let current = options;

  function remove() {
    if (!border) return;
    node.removeChild(border);
    border.destroy();
    border = undefined;
  }

  const focusChanged: NonNullable<ElementNode['onFocusChanged']> = function (focused, ...args) {
    const value = typeof current === 'function' ? current() : current;
    if (!focused || value === false) remove();
    else if (!border) {
      const { borderSpace = 6, style, children: _children, ...props } = typeof value === 'object' ? value : {};
      border = new ElementNode('view');
      Object.assign(border, {
        x: -borderSpace,
        y: -borderSpace,
        width: node.width + borderSpace * 2,
        height: node.height + borderSpace * 2,
        skipFocus: true,
        ...props,
        style: { ...BorderBoxStyle, ...style },
      });
      node.insertChild(border);
      border.render();
      border.alpha = 1;
      border.onDestroy ??= (element) => {
        if (!element.lng.animate) return;
        const transition = element.transition;
        return element.animate({ alpha: 0 }, typeof transition === 'object' && typeof transition.alpha === 'object'
          ? transition.alpha : undefined).start().waitUntilStopped();
      };
    }
    return previous?.call(this, focused, ...args);
  };

  node.onFocusChanged = focusChanged;
  return {
    update(value: BorderOptions) { current = value; },
    destroy() {
      if (node.onFocusChanged === focusChanged) node.onFocusChanged = previous;
      remove();
    },
  };
}
