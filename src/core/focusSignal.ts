// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import { createSubscriber } from 'svelte/reactivity';

export function createFocusSignal<T>(value: T) {
  let notify: (() => void) | undefined;
  const subscribe = createSubscriber((update) => {
    notify = update;
    return () => {
      notify = undefined;
    };
  });

  return [
    () => {
      subscribe();
      return value;
    },
    (next: T) => {
      if (next !== value) {
        value = next;
        notify?.();
      }
      return next;
    },
  ] as const;
}
