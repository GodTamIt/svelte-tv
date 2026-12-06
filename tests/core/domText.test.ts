// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { expect, it, vi } from 'vitest';
import { DOMRendererMain } from '../../src/core/dom-renderer/domRenderer.js';

it('reports text overflow in the loaded payload without a FontFaceSet', () => {
  const root = document.createElement('div');
  const fonts = Object.getOwnPropertyDescriptor(document, 'fonts');
  Object.defineProperty(document, 'fonts', { value: undefined, configurable: true });
  const renderer = new DOMRendererMain({}, root);
  vi.useFakeTimers();
  try {
    const text = renderer.createTextNode({
      parent: renderer.root,
      text: 'Overflow',
      contain: 'both',
      w: 60,
      h: 20,
    });
    Object.defineProperties(text.div, {
      clientWidth: { value: 60 },
      clientHeight: { value: 20 },
      scrollWidth: { value: 60 },
      scrollHeight: { value: 40 },
    });
    const loaded = vi.fn();
    text.on('loaded', loaded);

    vi.runAllTimers();

    expect(loaded).toHaveBeenCalledWith(text, {
      type: 'text',
      dimensions: { w: 60, h: 20 },
      truncated: true,
    });
  } finally {
    vi.useRealTimers();
    renderer.destroy();
    if (fonts) Object.defineProperty(document, 'fonts', fonts);
    else Reflect.deleteProperty(document, 'fonts');
  }
});
