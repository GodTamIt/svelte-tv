// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import { mount, type Component, type MountOptions } from 'svelte';
import type { ElementNode } from '../core/elementNode.js';
import renderer from '../renderer.js';

export function mountScene<Props extends Record<string, unknown>>(
  component: Component<Props>, target: ElementNode, props: Props, context: Map<unknown, unknown>,
  anchor?: ReturnType<typeof renderer.createComment>,
) {
  return mount(component, { renderer, target, props, context, anchor } as MountOptions<Props, typeof renderer>);
}
