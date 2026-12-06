// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { flushSync, mount, unmount } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';
import {
  activeElement,
  ElementNode,
  focusPath,
  setActiveElement,
  useFocusManager,
} from '../../src/core/index.js';
import { setActiveElementCore, setFocusPath } from '../../src/core/focusManager.js';
import { observeFocus } from './focusObserver.svelte.js';

afterEach(() => {
  setActiveElement(undefined);
  setFocusPath([]);
});

it('installs the document listeners on mount and removes them on unmount', async () => {
  const node = new ElementNode('view');
  const enter = vi.fn();
  node.onEnter = enter;
  setActiveElementCore(node);
  const press = () =>
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  const app = mount(
    () => {
      useFocusManager();
      return {};
    },
    { target: document.createElement('div') },
  );

  try {
    flushSync();
    press();
    expect(enter).toHaveBeenCalledTimes(1);
  } finally {
    await unmount(app);
  }
  press();
  expect(enter).toHaveBeenCalledTimes(1);
});

it('does not bind a component listener disposed before mount effects run', async () => {
  const target = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const app = mount(
    () => {
      useFocusManager(undefined, target)();
      return {};
    },
    { target: document.createElement('div') },
  );
  try {
    flushSync();
    expect(target.addEventListener).not.toHaveBeenCalled();
  } finally {
    await unmount(app);
  }
});

it('notifies Svelte effects of active element and path changes without Proxy', () => {
  const node = new ElementNode('view');
  const read = vi.fn();
  vi.stubGlobal('Proxy', undefined);
  try {
    const stop = observeFocus(() => read(activeElement(), focusPath()));
    try {
      flushSync();
      setActiveElementCore(node);
      flushSync();
      setActiveElement(undefined);
      flushSync();
    } finally {
      stop();
    }
  } finally {
    vi.unstubAllGlobals();
  }

  expect(read.mock.calls).toEqual([
    [undefined, []],
    [node, [node]],
    [undefined, [node]],
  ]);
});
