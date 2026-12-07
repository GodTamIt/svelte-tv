// SPDX-License-Identifier: Apache-2.0
// Adapted for Svelte TV; see NativeScript-NOTICE.txt.

const keyCodes: Readonly<Record<string, number>> = {
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
  Enter: 13, Backspace: 8, MediaPlayPause: 179,
};

class KeyEvent {
  defaultPrevented = false;
  readonly timeStamp = performance.now();
  readonly keyCode: number;

  constructor(readonly type: "keydown" | "keyup", readonly key: string, readonly repeat: boolean) {
    this.keyCode = keyCodes[key] ?? 0;
  }

  preventDefault() {
    this.defaultPrevented = true;
  }
}

export interface KeyBridgeTarget {
  dispatchEvent(event: KeyEvent): boolean;
}

export class KeyBridge {
  private readonly held = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly target: KeyBridgeTarget) {}

  down(key: string): boolean {
    clearTimeout(this.held.get(key));
    const repeat = () => {
      // A listener can release the key synchronously during dispatch.
      this.held.set(key, setTimeout(repeat, 80));
      this.dispatch("keydown", key, true);
    };
    this.held.set(key, setTimeout(repeat, 400));
    return this.dispatch("keydown", key);
  }

  up(key: string) {
    const timer = this.held.get(key);
    // UIKit can cancel a press after suspend already released it.
    if (timer === undefined) return;
    clearTimeout(timer);
    this.held.delete(key);
    this.dispatch("keyup", key);
  }

  tap(key: string) {
    this.down(key);
    this.up(key);
  }

  releaseAll() {
    for (const key of this.held.keys()) this.up(key);
  }

  private dispatch(type: "keydown" | "keyup", key: string, repeat = false): boolean {
    const event = new KeyEvent(type, key, repeat);
    return this.target.dispatchEvent(event) && !event.defaultPrevented;
  }
}
