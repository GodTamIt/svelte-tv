// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { flushSync } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Config } from '../../src/core/config.js';
import { DOMNode } from '../../src/core/dom-renderer/domRenderer.js';
import { createRenderer } from '../../src/mount.js';
import Scene from './imageSourceScene.svelte';

vi.mock('../../src/core/env.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/core/env.js')>(),
  DOM_RENDERING: true,
}));

let scene: ReturnType<typeof createRenderer>;
let host: HTMLElement;
let originalDomRendererEnabled: boolean;

beforeEach(() => {
  originalDomRendererEnabled = Config.domRendererEnabled;
  Config.domRendererEnabled = true;
  host = document.body.appendChild(document.createElement('div'));
  scene = createRenderer({}, host);
});

afterEach(async () => {
  await scene?.destroy();
  Config.domRendererEnabled = originalDomRendererEnabled;
  host.remove();
});

it('clears a scene image when its attribute becomes undefined or its View prop is omitted', () => {
  const app = scene.render(Scene);
  flushSync();

  const nodes = scene.rootNode.children.map(({ lng }) => {
    if (!(lng instanceof DOMNode)) throw new Error('Expected a DOM node');
    return lng;
  });
  expect(nodes).toHaveLength(2);
  for (const node of nodes) expect(node.imgEl?.dataset.rawSrc).toBe('first.png');
  const mask = nodes[1]!.divBg;
  expect(mask?.style.maskImage).toContain('first.png');

  flushSync(() => app.update('second.png'));
  for (const node of nodes) {
    expect(node.imgEl?.dataset.rawSrc).toBe('second.png');
    node.imgEl!.dispatchEvent(new Event('load'));
    expect(node.imgEl!.style.opacity).toBe('1');
  }

  flushSync(() => app.update());
  for (const node of nodes) {
    expect(node.src).toBeNull();
    expect(node.div.querySelector('img')).toBeNull();
    expect(node.lazyImagePendingSrc).toBeNull();
    expect(node.color).toBe(0x00000000);
  }
  expect(mask?.isConnected).toBe(false);

  flushSync(() => app.update('third.png'));
  for (const node of nodes) {
    expect(node.imgEl?.dataset.rawSrc).toBe('third.png');
    expect(node.color).toBe(0xffffffff);
  }
});
