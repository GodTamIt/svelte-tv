// SPDX-License-Identifier: BSD-2-Clause
// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activeElement, Config, createRenderer, type ElementNode, type NavigableElement, type OnSelectedChanged } from 'svelte-tv';
import VirtualScene from './VirtualScene.svelte';

vi.mock('../../src/core/env.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/core/env.js')>(),
  DOM_RENDERING: true,
}));

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const initialConfig = { ...Config };
const id = () => activeElement()?.id;
let scene: ReturnType<typeof createRenderer>;
let container: HTMLDivElement;
let keys: HTMLDivElement;
let node: NavigableElement;

beforeEach(() => {
  Config.animationsEnabled = false;
  Config.domRendererEnabled = true;
  container = document.createElement('div');
  document.body.append(container);
  scene = createRenderer({ appWidth: 1920, appHeight: 1080 }, container);
  keys = document.createElement('div');
});

afterEach(async () => {
  await scene?.destroy();
  container?.remove();
  Config.animationsEnabled = initialConfig.animationsEnabled;
  Config.domRendererEnabled = initialConfig.domRendererEnabled;
});

async function mount(
  kind: 'row' | 'column' | 'grid',
  options: { wrap?: boolean; initial?: number; onEndReached?: () => void; onSelectedChanged?: OnSelectedChanged } = {},
) {
  const app = scene.render(VirtualScene, {
    kind,
    keys,
    ref: (element: ElementNode) => { node = element as NavigableElement; },
    ...options,
  });
  await flush();
  return app;
}

async function press(...names: string[]) {
  for (const key of names) {
    keys.dispatchEvent(new KeyboardEvent('keydown', { key }));
    keys.dispatchEvent(new KeyboardEvent('keyup', { key }));
    await flush();
  }
}

const mountedIds = () => node.children.map((child) => child.id);

describe('virtual navigation', () => {
  it('keeps the focused row item mounted and shifts by the unscaled slot', async () => {
    const onSelectedChanged = vi.fn<OnSelectedChanged>();
    await mount('row', { onSelectedChanged });
    expect([id(), node.selected, node.cursor, node.x]).toEqual(['cell-0', 0, 0, 50]);
    expect(mountedIds()).toEqual(['cell-0', 'cell-1', 'cell-2', 'cell-3', 'cell-4', 'cell-5']);
    const overlapping = node.children[2];

    await press('ArrowRight', 'ArrowRight');
    expect([id(), node.selected, node.cursor, node.x]).toEqual(['cell-2', 1, 2, -180]);
    expect(mountedIds()).toEqual(['cell-1', 'cell-2', 'cell-3', 'cell-4', 'cell-5', 'cell-6']);
    expect(node.children[1]).toBe(overlapping);
    expect(onSelectedChanged).toHaveBeenLastCalledWith(2, node, overlapping, 1);
  });

  it('wraps across data boundaries and supports scrolling without moving focus', async () => {
    await mount('row', { wrap: true });
    expect(mountedIds()[0]).toBe('cell-19');
    await press('ArrowLeft');
    expect([id(), node.selected, node.cursor]).toEqual(['cell-19', 1, 19]);
    node.scrollToIndex(18, { noFocus: true });
    await flush();
    expect([id(), node.cursor]).toEqual(['cell-19', 18]);
  });

  it('uses Up and Down for a column and clamps the cursor on shrink', async () => {
    const app = await mount('column', { initial: 8 });
    expect([id(), node.selected, node.cursor, node.y]).toEqual(['cell-8', 1, 8, -90]);
    await press('ArrowRight', 'ArrowDown');
    expect([id(), node.cursor]).toEqual(['cell-9', 9]);
    app.setCount(3);
    await flush();
    expect([id(), node.selected, node.cursor]).toEqual(['cell-2', 2, 2]);
  });

  it('moves by grid rows and keeps selection intact when the last row lacks a cell', async () => {
    await mount('grid', { initial: 14 });
    expect([id(), node.selected, node.cursor, node.y]).toEqual(['cell-14', 5, 14, -60]);
    await press('ArrowDown', 'ArrowDown');
    expect([id(), node.selected, node.cursor, node.y]).toEqual(['cell-17', 5, 17, -60]);
    await press('ArrowUp');
    expect([id(), node.selected, node.cursor]).toEqual(['cell-14', 5, 14]);
  });

  it('applies a pending grid selection after more items arrive', async () => {
    const onEndReached = vi.fn();
    const app = await mount('grid', { onEndReached });
    app.select(25);
    await flush();
    expect(onEndReached).toHaveBeenCalledTimes(1);
    expect([id(), node.cursor]).toEqual(['cell-0', 0]);

    app.setCount(30);
    await flush();
    expect([id(), node.selected, node.cursor, node.y]).toEqual(['cell-25', 4, 25, -60]);
    app.select(1);
    await flush();
    expect([id(), node.cursor, node.y]).toEqual(['cell-1', 1, 40]);
  });
});
