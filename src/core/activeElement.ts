// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.
// Ported from SolidTV; adapted for Svelte reactivity.

import { createFocusSignal } from './focusSignal.js';
import type { ElementNode } from './elementNode.js';

/**
 * The current active element, reactive when read by Svelte. The setter only
 * publishes the value; it does not move focus, dispatch callbacks, or update
 * the focus path. The built-in focus manager publishes through
 * `Config.setActiveElement` so hosts can supply their own focus management.
 */
export const [activeElement, setActiveElement] = createFocusSignal<
  ElementNode | undefined
>(undefined);
