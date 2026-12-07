// SPDX-License-Identifier: Apache-2.0

import { afterEach, expect, it, vi } from "vitest";
import { KeyBridge } from "../../hosts/nativescript/app/KeyBridge.js";
import { installShims } from "../../hosts/nativescript/app/hostShims.js";
import { bindRemote } from "../../hosts/nativescript/app/remote.js";
import { Config, ElementNode, setActiveElement } from "../../src/core/index.js";
import { setActiveElementCore, setFocusPath, useFocusManager, type KeyEventTarget } from "../../src/core/focusManager.js";

type NativePresses = { allObjects: { count: number; objectAtIndex(index: number): { type: number; key?: { keyCode: number } } } };

class FakeRecognizer {
  allowedPressTypes: number[] = [];
  delegate: object | null = null;
  state = 0;
  direction = 0;
  declare pressesBeganWithEvent: (presses: NativePresses, event: object) => void;
  declare pressesEndedWithEvent: (presses: NativePresses, event: object) => void;

  static extend(methods: object) {
    class Subclass extends FakeRecognizer {}
    Object.assign(Subclass.prototype, methods);
    return Subclass;
  }
}

const native = {
  NSObject: FakeRecognizer,
  UIGestureRecognizer: FakeRecognizer,
  UISwipeGestureRecognizer: { alloc: () => ({ initWithTargetAction: () => new FakeRecognizer() }) },
  UIGestureRecognizerDelegate: {},
  interop: { types: { void: "void", id: "id" } },
};

function window() {
  const installed = new Set<FakeRecognizer>();
  const view = {
    addGestureRecognizer(recognizer: object) { installed.add(recognizer as FakeRecognizer); },
    removeGestureRecognizer(recognizer: object) { installed.delete(recognizer as FakeRecognizer); },
  };
  return {
    installed,
    window: { addGestureRecognizer: vi.fn(), removeGestureRecognizer: vi.fn(), rootViewController: { view } },
  };
}

const presses = (type: number): NativePresses => ({ allObjects: { count: 1, objectAtIndex: () => ({ type }) } });

afterEach(() => {
  Config.preventDefaultOnHandledKeys = false;
  setActiveElement(undefined);
  setFocusPath([]);
  vi.useRealTimers();
});

it("passes unhandled Menu through UIKit but consumes one handled by the focus manager", () => {
  vi.useFakeTimers();
  const shim = { baseURI: "/sandbox/app" };
  class Xhr { open() {} }
  installShims({ document: shim, XMLHttpRequest: Xhr });
  const input = shim as unknown as KeyEventTarget & ConstructorParameters<typeof KeyBridge>[0];
  const keyup = vi.fn();
  input.addEventListener("keyup", keyup);
  Config.preventDefaultOnHandledKeys = true;
  const stopFocus = useFocusManager(undefined, input);
  const harness = window();
  const unbind = bindRemote(new KeyBridge(input), harness.window, native);
  try {
    expect(harness.window.addGestureRecognizer).not.toHaveBeenCalled();
    const menu = [...harness.installed].find((r) => r.allowedPressTypes.includes(5))!;
    expect(menu.pressesBeganWithEvent.length).toBe(2);
    menu.pressesBeganWithEvent(presses(5), {});
    expect(menu.state).toBe(5); // Failed: UIKit gets the press.
    expect(keyup).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);

    const leaf = new ElementNode("view");
    leaf.onBack = vi.fn(() => true);
    leaf.onBackRelease = vi.fn();
    setActiveElementCore(leaf);
    installShims({ document: shim, XMLHttpRequest: Xhr });
    menu.pressesBeganWithEvent(presses(5), {});
    expect(menu.state).toBe(1);
    expect(leaf.onBack).toHaveBeenCalledOnce();
    menu.pressesEndedWithEvent(presses(5), {});
    expect(menu.state).toBe(3);
    expect(leaf.onBackRelease).toHaveBeenCalledOnce();
    expect(keyup).toHaveBeenCalledTimes(2);
  } finally {
    unbind();
    stopFocus();
  }
  expect(harness.installed.size).toBe(0);
});

it("removes installed recognizers if the native host cannot finish binding input", () => {
  const harness = window();
  const view = harness.window.rootViewController.view;
  const add = view.addGestureRecognizer;
  view.addGestureRecognizer = (recognizer) => {
    if (harness.installed.size === 3) throw new Error("binding failed");
    add(recognizer);
  };
  expect(() => bindRemote(new KeyBridge({ dispatchEvent: () => true }), harness.window, native)).toThrow("binding failed");
  expect(harness.installed.size).toBe(0);
});
