// SPDX-License-Identifier: BSD-2-Clause

import { afterEach, expect, it, vi } from "vitest";
import { activeElement, Config, ElementNode, focusPath, setActiveElement } from "../../src/core/index.js";
import {
  setActiveElementCore,
  setFocusPath,
  suppressKeyUntilRelease,
  useFocusManager,
  type KeyEventLike,
  type KeyEventTarget,
} from "../../src/core/focusManager.js";
import { navigableForwardFocus, navigableHandleNavigation, spatialHandleNavigation } from "../../src/navigation/utils/handleNavigation.js";

type Phase = "keydown" | "keyup";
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
  Config.throttleInput = undefined;
  setActiveElement(undefined);
  setFocusPath([]);
});

it("publishes the raw active element without changing the focus path or states", () => {
  const previous = new ElementNode("view");
  const next = new ElementNode("view");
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

it("forwards deferred focus and only blurs nodes that leave the path", async () => {
  const root = new ElementNode("view");
  const first = new ElementNode("view");
  const second = new ElementNode("view");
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

it("reports the previous selection when forwarding focus past a skipped child", async () => {
  const row = new ElementNode("view");
  const skipped = new ElementNode("view");
  const next = new ElementNode("view");
  skipped.skipFocus = true;
  row.insertChild(skipped);
  row.insertChild(next);
  row.rendered = skipped.rendered = next.rendered = true;
  row.selected = 0;
  row.forwardFocus = navigableForwardFocus;
  row.onSelectedChanged = vi.fn();

  row.setFocus();
  await Promise.resolve();

  expect(activeElement()).toBe(next);
  expect(row.selected).toBe(1);
  expect(row.onSelectedChanged).toHaveBeenCalledWith(1, row, next, 0);
});

it("forwards focus back past a skipped child at the end of the row", async () => {
  const row = new ElementNode("view");
  const card = new ElementNode("view");
  const loading = new ElementNode("view");
  loading.skipFocus = true;
  row.insertChild(card);
  row.insertChild(loading);
  row.rendered = card.rendered = loading.rendered = true;
  row.selected = 5;
  row.forwardFocus = navigableForwardFocus;

  row.setFocus();
  await Promise.resolve();

  expect(activeElement()).toBe(card);
  expect(row.selected).toBe(0);
});

it("captures and bubbles native keys, cancelling only handled events and disposing both listeners", () => {
  const root = new ElementNode("view");
  const leaf = new ElementNode("view");
  root.insertChild(leaf);
  setActiveElementCore(leaf);
  const order: string[] = [];
  root.onCaptureEnter = () => { order.push("root capture"); };
  leaf.onCaptureEnter = () => { order.push("leaf capture"); };
  leaf.onEnter = vi.fn(() => { order.push("leaf bubble"); });
  root.onEnter = vi.fn(() => { order.push("root bubble"); return true; });
  leaf.onEnterRelease = vi.fn();
  Config.preventDefaultOnHandledKeys = true;
  const target = new NativeTarget();
  dispose = useFocusManager(undefined, target);
  const pressed = { key: "Enter", keyCode: 13, repeat: false, preventDefault: vi.fn() };
  const released = { ...pressed, preventDefault: vi.fn() };

  target.dispatch("keydown", pressed);
  target.dispatch("keyup", released);

  expect(order).toEqual(["root capture", "leaf capture", "leaf bubble", "root bubble"]);
  expect(leaf.onEnter).toHaveBeenCalledWith(pressed, leaf, leaf, "Enter");
  expect(root.onEnter).toHaveBeenCalledWith(pressed, root, leaf, "Enter");
  expect(leaf.onEnterRelease).toHaveBeenCalledWith(released, leaf, leaf, "Enter");
  expect(pressed.preventDefault).toHaveBeenCalledTimes(1);
  expect(released.preventDefault).not.toHaveBeenCalled();

  dispose();
  dispose();
  expect(target.listeners.keydown.size).toBe(0);
  expect(target.listeners.keyup.size).toBe(0);
});

it("starts a new binding with defaults after disposing custom key aliases", () => {
  const target = new NativeTarget();
  const leaf = new ElementNode("view");
  leaf.onEnter = vi.fn(() => true);
  leaf.onBack = vi.fn(() => true);
  setActiveElementCore(leaf);
  const enter = { key: "Enter", keyCode: 13, repeat: false };
  const alias = { key: "RemoteBack", keyCode: 0, repeat: false };

  dispose = useFocusManager({ Enter: null, Back: "RemoteBack" }, target);
  target.dispatch("keydown", enter);
  target.dispatch("keydown", alias);
  expect(leaf.onEnter).not.toHaveBeenCalled();
  expect(leaf.onBack).toHaveBeenCalledTimes(1);
  dispose();

  dispose = useFocusManager(undefined, target);
  target.dispatch("keydown", enter);
  target.dispatch("keydown", alias);
  expect(leaf.onEnter).toHaveBeenCalledTimes(1);
  expect(leaf.onBack).toHaveBeenCalledTimes(1);
});

it.each([
  ["linear", navigableHandleNavigation],
  ["spatial", spatialHandleNavigation],
] as const)("uses mapped actions before raw arrows for %s navigation", async (_kind, navigate) => {
  const row = new ElementNode("view");
  const first = new ElementNode("view");
  const second = new ElementNode("view");
  row.insertChild(first);
  row.insertChild(second);
  row.rendered = first.rendered = second.rendered = true;
  row.selected = 1;
  row.onLeft = row.onEnter = navigate;
  row.onKeyPress = function (event, mappedEvent, target, leaf) {
    if (mappedEvent === undefined) return navigate.call(this, event, target, leaf);
  };
  setActiveElementCore(second);
  const target = new NativeTarget();
  dispose = useFocusManager({ Left: ["RemoteLeft", 412], Right: null, Enter: "ArrowLeft" }, target);

  target.dispatch("keydown", { key: "RemoteLeft", keyCode: 0, repeat: false });
  await Promise.resolve();
  expect(activeElement()).toBe(first);

  target.dispatch("keydown", { key: "ArrowRight", keyCode: 39, repeat: false });
  await Promise.resolve();
  expect(activeElement()).toBe(second);

  Config.preventDefaultOnHandledKeys = true;
  const preventDefault = vi.fn();
  target.dispatch("keydown", { key: "ArrowLeft", keyCode: 37, repeat: false, preventDefault });
  await Promise.resolve();
  expect(activeElement()).toBe(second);
  expect(preventDefault).not.toHaveBeenCalled();

  target.dispatch("keydown", { key: "Unidentified", keyCode: 412, repeat: false });
  await Promise.resolve();
  expect(activeElement()).toBe(first);
});

it.each(["global", "element"])("does not let a release change the key used for %s throttling", (scope) => {
  const target = new NativeTarget();
  const leaf = new ElementNode("view");
  leaf.onLeft = vi.fn(() => true);
  leaf.onRight = vi.fn(() => true);
  leaf.onRightRelease = vi.fn(() => true);
  if (scope === "global") Config.throttleInput = 10_000;
  else leaf.throttleInput = 10_000;
  setActiveElementCore(leaf);
  dispose = useFocusManager(undefined, target);
  const left = { key: "ArrowLeft", keyCode: 37, repeat: false };
  const right = { key: "ArrowRight", keyCode: 39, repeat: false };

  target.dispatch("keydown", left);
  target.dispatch("keyup", right);
  target.dispatch("keydown", right);
  target.dispatch("keydown", { ...right, repeat: true });

  expect(leaf.onLeft).toHaveBeenCalledTimes(1);
  expect(leaf.onRightRelease).toHaveBeenCalledTimes(1);
  expect(leaf.onRight).toHaveBeenCalledTimes(1);
});

it.each(["global", "element"])("uses remote codes for %s throttling when the key name is missing", (scope) => {
  const target = new NativeTarget();
  const leaf = new ElementNode("view");
  leaf.onLeft = vi.fn(() => true);
  leaf.onUp = vi.fn(() => true);
  if (scope === "global") Config.throttleInput = 10_000;
  else leaf.throttleInput = 10_000;
  setActiveElementCore(leaf);
  dispose = useFocusManager(undefined, target);

  target.dispatch("keydown", { key: "ArrowLeft", keyCode: 37, repeat: false });
  target.dispatch("keydown", { key: "Unidentified", keyCode: 37, repeat: true });
  target.dispatch("keydown", { key: "Unidentified", keyCode: 38, repeat: false });

  expect(leaf.onLeft).toHaveBeenCalledOnce();
  expect(leaf.onUp).toHaveBeenCalledOnce();
});

it("maps remote key codes on engines without KeyboardEvent.key", () => {
  const target = new NativeTarget();
  const leaf = new ElementNode("view");
  leaf.onUp = vi.fn(() => true);
  leaf.onEnter = vi.fn(() => true);
  leaf.onBack = vi.fn(() => true);
  setActiveElementCore(leaf);
  dispose = useFocusManager(undefined, target);
  const legacy = (keyCode: number) => ({ key: undefined as unknown as string, keyCode, repeat: false });

  target.dispatch("keydown", legacy(38));
  target.dispatch("keydown", legacy(13));
  target.dispatch("keydown", legacy(10009));

  expect(leaf.onUp).toHaveBeenCalledTimes(1);
  expect(leaf.onEnter).toHaveBeenCalledTimes(1);
  expect(leaf.onBack).toHaveBeenCalledTimes(1);
});

it.each([
  { key: "MediaPlayPause", keyCode: 0 },
  { key: "Unidentified", keyCode: 10252 },
])("routes play/pause from a modern or legacy host: $key/$keyCode", (identity) => {
  const target = new NativeTarget();
  const leaf = new ElementNode("view");
  leaf.onMediaPlayPause = vi.fn(() => true);
  leaf.onMediaPlayPauseRelease = vi.fn(() => true);
  setActiveElementCore(leaf);
  dispose = useFocusManager(undefined, target);
  const press = { ...identity, repeat: false, preventDefault: vi.fn() };
  const release = { ...press, preventDefault: vi.fn() };
  Config.preventDefaultOnHandledKeys = true;

  target.dispatch("keydown", press);
  target.dispatch("keyup", release);

  expect(leaf.onMediaPlayPause).toHaveBeenCalledExactlyOnceWith(press, leaf, leaf, "MediaPlayPause");
  expect(leaf.onMediaPlayPauseRelease).toHaveBeenCalledExactlyOnceWith(release, leaf, leaf, "MediaPlayPause");
  expect(press.preventDefault).toHaveBeenCalledOnce();
  expect(release.preventDefault).toHaveBeenCalledOnce();
});

it("releases a key mapped by name when its key-up carries only the code", () => {
  const target = new NativeTarget();
  const leaf = new ElementNode("view");
  leaf.onBack = vi.fn(() => true);
  leaf.onBackRelease = vi.fn(() => true);
  setActiveElementCore(leaf);
  dispose = useFocusManager({ Back: "RemoteBack" }, target);
  const up = { key: "Unidentified", keyCode: 999, repeat: false };

  target.dispatch("keydown", { key: "RemoteBack", keyCode: 999, repeat: false });
  target.dispatch("keyup", up);
  target.dispatch("keyup", up);

  expect(leaf.onBack).toHaveBeenCalledTimes(1);
  expect(leaf.onBackRelease).toHaveBeenCalledTimes(1);
  expect(leaf.onBackRelease).toHaveBeenCalledWith(up, leaf, leaf, "Back");
});

it("drops inferred repeats from immutable native events until key-up matches their code", () => {
  Config.inferKeyRepeat = 10_000;
  const target = new NativeTarget();
  dispose = useFocusManager({ Back: 461 }, target);
  const source = new ElementNode("view");
  const destination = new ElementNode("view");
  const onRelease = vi.fn();
  destination.onBack = vi.fn();
  destination.onBackRelease = vi.fn();
  source.onBack = (event: KeyboardEvent) => {
    suppressKeyUntilRelease(event, onRelease);
    setActiveElementCore(destination);
    return true;
  };
  setActiveElementCore(source);
  const down = () => Object.freeze({ key: "GoBack", keyCode: 461, repeat: false });
  const up = { key: "Unidentified", keyCode: 461, repeat: false };

  vi.stubGlobal("performance", undefined);
  try {
    target.dispatch("keydown", down());
    target.dispatch("keydown", down());
    target.dispatch("keyup", up);
    target.dispatch("keydown", down());
  } finally {
    vi.unstubAllGlobals();
  }

  expect(onRelease).toHaveBeenCalledTimes(1);
  expect(destination.onBackRelease).toHaveBeenCalledWith(up, destination, destination, "Back");
  expect(destination.onBack).toHaveBeenCalledTimes(1);
});

it("can initialize without browser globals, a renderer or Proxy", async () => {
  expect(typeof document).toBe("undefined");
  expect(typeof window).toBe("undefined");
  vi.resetModules();
  vi.stubGlobal("Proxy", undefined);
  let result: number;
  try {
    const core = await import("../../src/core/index.js");
    core.useFocusManager()();
    core.loadFontToDom({ fontFamily: "Test", fontUrl: "test.woff2" });
    const node = new core.ElementNode("view");
    core.setActiveElement(node);
    result = Number(core.activeElement() === node) + core.focusPath().length;
  } finally {
    vi.unstubAllGlobals();
  }
  expect(result).toBe(1);
});
