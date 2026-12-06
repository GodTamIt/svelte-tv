// SPDX-License-Identifier: BSD-2-Clause

import { afterEach, expect, it, vi } from 'vitest';
import { activeElement, Config, ElementNode, focusPath, setActiveElement } from '../../src/core/index.js';
import {
  setActiveElementCore,
  setFocusPath,
  suppressKeyUntilRelease,
  useFocusManager,
  type KeyEventLike,
  type KeyEventTarget,
} from '../../src/core/focusManager.js';

type Phase = 'keydown' | 'keyup';
type Listener = (event: KeyEventLike) => void;

class NativeTarget implements KeyEventTarget {
  listeners = { keydown: new Set<Listener>(), keyup: new Set<Listener>() };

  addEventListener(phase: Phase, listener: Listener) {
    this.listeners[phase].add(listener);
  }

  removeEventListener(phase: Phase, listener: Listener) {
    this.listeners[phase].delete(listener);
  }

  dispatch(phase: Phase, event: KeyEventLike) {
    for (const listener of this.listeners[phase]) listener(event);
  }
}

const defaultPublish = Config.setActiveElement;
let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  Config.setActiveElement = defaultPublish;
  Config.preventDefaultOnHandledKeys = false;
  Config.inferKeyRepeat = undefined;
  setActiveElement(undefined);
  setFocusPath([]);
});

it('publishes the raw active element without changing the focus path or states', () => {
  const previous = new ElementNode('view');
  const next = new ElementNode('view');
  next.onFocus = vi.fn();
  previous.onBlur = vi.fn();
  setActiveElementCore(previous);

  setActiveElement(next);

  expect(activeElement()).toBe(next);
  expect(focusPath()).toEqual([previous]);
  expect(previous.states.has(Config.focusStateKey)).toBe(true);
  expect(next.states.has(Config.focusStateKey)).toBe(false);
  expect(next.onFocus).not.toHaveBeenCalled();
  expect(previous.onBlur).not.toHaveBeenCalled();
});

it('forwards deferred focus and only blurs nodes that leave the path', async () => {
  const root = new ElementNode('view');
  const first = new ElementNode('view');
  const second = new ElementNode('view');
  root.insertChild(first);
  root.insertChild(second);
  root.rendered = first.rendered = second.rendered = true;
  root.forwardFocus = 0;
  root.onFocus = vi.fn();
  root.onBlur = vi.fn();
  first.onBlur = vi.fn();
  second.onFocusChanged = vi.fn();
  const publish = vi.fn(setActiveElement);
  Config.setActiveElement = publish;
  dispose = useFocusManager(undefined, new NativeTarget());

  root.setFocus();
  expect(activeElement()).toBeUndefined();
  await Promise.resolve();
  expect(activeElement()).toBe(first);
  expect(focusPath()).toEqual([first, root]);

  second.setFocus();
  await Promise.resolve();
  expect(activeElement()).toBe(second);
  expect(focusPath()).toEqual([second, root]);
  expect(publish.mock.calls).toEqual([[first], [second]]);
  expect(root.onFocus).toHaveBeenCalledTimes(1);
  expect(root.onBlur).not.toHaveBeenCalled();
  expect(first.onBlur).toHaveBeenCalledWith(second, first, first);
  expect(second.onFocusChanged).toHaveBeenCalledWith(true, second, first, second);
  expect(first.states.has(Config.focusStateKey)).toBe(false);
  expect(root.states.has(Config.focusStateKey)).toBe(true);
  expect(second.states.has(Config.focusStateKey)).toBe(true);
});

it('captures and bubbles native keys, cancelling only handled events and disposing both listeners', () => {
  const root = new ElementNode('view');
  const leaf = new ElementNode('view');
  root.insertChild(leaf);
  setActiveElementCore(leaf);
  const order: string[] = [];
  root.onCaptureEnter = () => { order.push('root capture'); };
  leaf.onCaptureEnter = () => { order.push('leaf capture'); };
  leaf.onEnter = vi.fn(() => { order.push('leaf bubble'); });
  root.onEnter = () => { order.push('root bubble'); return true; };
  leaf.onEnterRelease = vi.fn();
  Config.preventDefaultOnHandledKeys = true;
  const target = new NativeTarget();
  dispose = useFocusManager(undefined, target);
  const pressed = { key: 'Enter', keyCode: 13, repeat: false, preventDefault: vi.fn() };
  const released = { ...pressed, preventDefault: vi.fn() };

  target.dispatch('keydown', pressed);
  target.dispatch('keyup', released);

  expect(order).toEqual(['root capture', 'leaf capture', 'leaf bubble', 'root bubble']);
  expect(leaf.onEnter).toHaveBeenCalledWith(pressed, leaf, leaf);
  expect(leaf.onEnterRelease).toHaveBeenCalledWith(released, leaf, leaf);
  expect(pressed.preventDefault).toHaveBeenCalledTimes(1);
  expect(released.preventDefault).not.toHaveBeenCalled();

  dispose();
  dispose();
  expect(target.listeners.keydown.size).toBe(0);
  expect(target.listeners.keyup.size).toBe(0);
});

it('drops inferred repeats from immutable native events until key-up matches their code', () => {
  Config.inferKeyRepeat = 10_000;
  const target = new NativeTarget();
  dispose = useFocusManager({ Back: 461 }, target);
  const source = new ElementNode('view');
  const destination = new ElementNode('view');
  const onRelease = vi.fn();
  destination.onBack = vi.fn();
  destination.onBackRelease = vi.fn();
  source.onBack = (event: KeyboardEvent) => {
    suppressKeyUntilRelease(event, onRelease);
    setActiveElementCore(destination);
    return true;
  };
  setActiveElementCore(source);
  const down = () => Object.freeze({ key: 'GoBack', keyCode: 461, repeat: false });
  const up = { key: 'Unidentified', keyCode: 461, repeat: false };

  vi.stubGlobal('performance', undefined);
  try {
    target.dispatch('keydown', down());
    target.dispatch('keydown', down());
    target.dispatch('keyup', up);
    target.dispatch('keydown', down());
  } finally {
    vi.unstubAllGlobals();
  }

  expect(onRelease).toHaveBeenCalledTimes(1);
  expect(destination.onBackRelease).toHaveBeenCalledWith(up, destination, destination);
  expect(destination.onBack).toHaveBeenCalledTimes(1);
});

it('can initialize without browser globals, a renderer or Proxy', async () => {
  expect(typeof document).toBe('undefined');
  expect(typeof window).toBe('undefined');
  vi.resetModules();
  vi.stubGlobal('Proxy', undefined);
  let result: number;
  try {
    const core = await import('../../src/core/index.js');
    core.useFocusManager()();
    core.loadFontToDom({ fontFamily: 'Test', fontUrl: 'test.woff2' });
    const node = new core.ElementNode('view');
    core.setActiveElement(node);
    result = Number(core.activeElement() === node) + core.focusPath().length;
  } finally {
    vi.unstubAllGlobals();
  }
  expect(result).toBe(1);
});
