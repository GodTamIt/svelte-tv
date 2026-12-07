// SPDX-License-Identifier: Apache-2.0
// Adapted for Svelte TV; see NativeScript-NOTICE.txt.

import type { KeyBridge } from "./KeyBridge";

interface RemoteView {
  addGestureRecognizer(recognizer: object): void;
  removeGestureRecognizer(recognizer: object): void;
}

interface RemoteWindow extends RemoteView {
  rootViewController: { view: RemoteView } | null;
}

interface NativePress {
  readonly type: number;
  readonly key?: { readonly keyCode: number } | null;
}

interface NativePresses {
  readonly allObjects: {
    readonly count: number;
    objectAtIndex(index: number): NativePress;
  };
}

interface NativeRecognizer {
  allowedPressTypes: number[];
  delegate: object | null;
  state: number;
}

interface PressRecognizer extends NativeRecognizer {
  channel?: PressChannel | null;
}

interface SwipeRecognizer extends NativeRecognizer {
  direction: number;
}

interface SwipeTarget {
  onSwipe?: ((recognizer: SwipeRecognizer) => void) | null;
}

interface NativeClass<T extends object> {
  new (): T;
  extend(methods: object, options: {
    name: string;
    protocols?: object[];
    exposedMethods?: Record<string, { returns: unknown; params: unknown[] }>;
  }): NativeClass<T>;
}

interface NativeRuntime {
  NSObject: NativeClass<object>;
  UIGestureRecognizer: NativeClass<NativeRecognizer>;
  UISwipeGestureRecognizer: { alloc(): { initWithTargetAction(target: object, action: string): SwipeRecognizer } };
  UIGestureRecognizerDelegate: object;
  interop: { types: { void: unknown; id: unknown } };
}

function nativeRuntime(): NativeRuntime {
  const host = globalThis as unknown as Partial<NativeRuntime>;
  if (!host.NSObject || !host.UIGestureRecognizer || !host.UISwipeGestureRecognizer ||
      !host.UIGestureRecognizerDelegate || !host.interop) {
    throw new Error("The Siri Remote adapter needs the NativeScript Apple runtime");
  }
  return host as NativeRuntime;
}

// UIPressType, except Delete: tvOS uses 2000 plus its HID usage and exposes the key separately.
const buttons = [
  { type: 0, key: "ArrowUp" }, { type: 1, key: "ArrowDown" },
  { type: 2, key: "ArrowLeft" }, { type: 3, key: "ArrowRight" },
  { type: 4, key: "Enter" }, { type: 5, key: "Backspace", menu: true },
  { type: 6, key: "MediaPlayPause", tap: true },
  { type: 2042, key: "Backspace", tap: true, hid: 42 },
] as const satisfies readonly Button[];

interface Button {
  type: number;
  key: string;
  tap?: true;
  menu?: true;
  hid?: number;
}

const swipeKeys: Readonly<Record<number, string>> = {
  1: "ArrowRight", 2: "ArrowLeft", 4: "ArrowUp", 8: "ArrowDown",
};

// UIGestureRecognizerState
const began = 1, ended = 3, cancelled = 4, failed = 5;

class PressChannel {
  private held = false;

  constructor(private readonly keys: KeyBridge, private readonly button: Button) {}

  matches(presses: NativePresses) {
    const { allObjects } = presses;
    const { type, hid } = this.button;
    for (let i = 0; i < allObjects.count; i++) {
      const press = allObjects.objectAtIndex(i);
      if (hid === undefined ? press.type === type : press.key?.keyCode === hid) return true;
    }
    return false;
  }

  start(): number {
    const { key, menu, tap } = this.button;
    if (tap) {
      this.keys.tap(key);
    } else {
      const unhandled = this.keys.down(key);
      if (menu && unhandled) {
        // Failed recognizers leave Menu to UIKit and never see its release.
        this.keys.up(key);
        return failed;
      }
      this.held = true;
    }
    return began;
  }

  release() {
    if (!this.held) return;
    this.held = false;
    this.keys.up(this.button.key);
  }
}

function createClasses(runtime: NativeRuntime) {
  // NativeScript matches Objective-C selectors by name and parameter count.
  const methods = {
    pressesBeganWithEvent(this: PressRecognizer, presses: NativePresses, _event: object) {
      const channel = this.channel;
      if (channel?.matches(presses)) this.state = channel.start();
    },
    pressesEndedWithEvent(this: PressRecognizer, presses: NativePresses, _event: object) {
      const channel = this.channel;
      if (!channel?.matches(presses)) return;
      channel.release();
      this.state = ended;
    },
    pressesCancelledWithEvent(this: PressRecognizer, presses: NativePresses, _event: object) {
      const channel = this.channel;
      if (!channel?.matches(presses)) return;
      channel.release();
      this.state = cancelled;
    },
  };
  const press = runtime.UIGestureRecognizer.extend(methods, {
    name: "SvelteTVPressRecognizer",
  }) as NativeClass<PressRecognizer>;
  const swipeTarget = runtime.NSObject.extend({
    swiped(this: SwipeTarget, recognizer: SwipeRecognizer) {
      this.onSwipe?.(recognizer);
    },
  }, {
    name: "SvelteTVSwipeTarget",
    exposedMethods: { swiped: { returns: runtime.interop.types.void, params: [runtime.interop.types.id] } },
  }) as NativeClass<SwipeTarget>;
  const delegate = runtime.NSObject.extend({
    // Buttons can overlap; swipes stay exclusive so diagonals never emit two arrows.
    gestureRecognizerShouldRecognizeSimultaneouslyWithGestureRecognizer(a: PressRecognizer, b: PressRecognizer) {
      return a.channel != null && b.channel != null;
    },
  }, {
    name: "SvelteTVRecognizerDelegate", protocols: [runtime.UIGestureRecognizerDelegate],
  });
  return { press, swipeTarget, delegate };
}

const classCache = new WeakMap<NativeRuntime["UIGestureRecognizer"], ReturnType<typeof createClasses>>();
// UIKit can keep a recognizer alive after NativeScript collects its JS wrapper and press channel.
const liveBindings = new Set<object>();

export function bindRemote(keys: KeyBridge, window: RemoteWindow, runtime = nativeRuntime()) {
  let native = classCache.get(runtime.UIGestureRecognizer);
  if (!native) {
    native = createClasses(runtime);
    classCache.set(runtime.UIGestureRecognizer, native);
  }
  // The recognizers on the window itself do not see presses from the focused Canvas on tvOS.
  const host = window.rootViewController?.view ?? window;
  const delegate = new native.delegate();
  const swipeTarget = new native.swipeTarget();
  const installed: PressRecognizer[] = [];
  const binding = { delegate, swipeTarget, installed };
  const unbind = () => {
    for (const recognizer of installed.splice(0)) {
      recognizer.channel?.release();
      recognizer.channel = null;
      host.removeGestureRecognizer(recognizer);
      recognizer.delegate = null;
    }
    swipeTarget.onSwipe = null;
    liveBindings.delete(binding);
  };
  const add = (recognizer: PressRecognizer) => {
    recognizer.delegate = delegate;
    host.addGestureRecognizer(recognizer);
    installed.push(recognizer);
  };
  try {
    for (const button of buttons) {
      const recognizer = new native.press();
      recognizer.channel = new PressChannel(keys, button);
      recognizer.allowedPressTypes = [button.type];
      add(recognizer);
    }
    swipeTarget.onSwipe = (recognizer) => {
      const key = swipeKeys[recognizer.direction];
      if (key) keys.tap(key);
    };
    for (const direction of Object.keys(swipeKeys)) {
      const recognizer = runtime.UISwipeGestureRecognizer.alloc().initWithTargetAction(swipeTarget, "swiped");
      recognizer.direction = Number(direction);
      add(recognizer);
    }
  } catch (error) {
    unbind();
    throw error;
  }
  liveBindings.add(binding);
  return unbind;
}
