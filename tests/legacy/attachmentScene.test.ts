// SPDX-License-Identifier: BSD-2-Clause

import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runInContext, type Context } from 'node:vm';
import { build } from 'vite';
import { expect, it, vi } from 'vitest';
import type { ElementNode } from '../../src/core/elementNode.js';
import { legacyProps } from '../../src/legacy/plugin.js';
import { svelteTV } from '../../src/vite.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (html: string, options: { runScripts: 'outside-only' }) => {
    getInternalVMContext(): Context;
    window: Window;
  };
};

type Fixture = {
  mountScene(record: (phase: string, node: ElementNode) => void): {
    nodes: ElementNode[];
    replace(): void;
    clear(): void;
    destroy(): Promise<void>;
  };
};

it('forwards scene attachments through the fixed-shape props fallback without Proxy', async () => {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    plugins: [legacyProps(), svelteTV()],
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL('./fixtures/attachmentScene.js', import.meta.url)),
        name: 'AttachmentScene',
        formats: ['iife'],
      },
    },
  });
  const [bundle] = Array.isArray(result) ? result : [result];
  if (!bundle || !('output' in bundle)) throw new Error('Missing fixture bundle');
  const entry = bundle.output.find((item) => item.type === 'chunk' && item.isEntry);
  if (!entry || entry.type !== 'chunk') throw new Error('Missing fixture bundle entry');

  const dom = new JSDOM('', { runScripts: 'outside-only' });
  try {
    const browser = dom.getInternalVMContext();
    runInContext('delete globalThis.Proxy;', browser);
    expect(runInContext('typeof Proxy', browser)).toBe('undefined');
    const fixture = runInContext(`${entry.code}\nAttachmentScene;`, browser) as Fixture;
    const record = vi.fn<(phase: string, node: ElementNode) => void>();
    const scene = fixture.mountScene(record);
    try {
      expect(scene.nodes.map((node) => node.id)).toEqual(['view', 'text']);
      expect(scene.nodes[0]?.width).toBe(120);
      expect((scene.nodes[0]?.onEnter as () => unknown)()).toBe(true);

      for (const node of scene.nodes) {
        expect(record).toHaveBeenCalledWith('+direct first', node);
        expect(record).toHaveBeenCalledWith('+spread first', node);
      }
      scene.replace();
      for (const node of scene.nodes) {
        expect(record).toHaveBeenCalledWith('-direct first', node);
        expect(record).toHaveBeenCalledWith('-spread first', node);
        expect(record).toHaveBeenCalledWith('+direct next', node);
        expect(record).toHaveBeenCalledWith('+spread next', node);
      }
      record.mockClear();
      scene.clear();
      scene.replace();
      expect(record).toHaveBeenCalledTimes(8);
      for (const node of scene.nodes) {
        expect(record).toHaveBeenCalledWith('-spread next', node);
        expect(record).toHaveBeenCalledWith('+spread next', node);
      }
      record.mockClear();
    } finally {
      await scene.destroy();
    }
    expect(record).toHaveBeenCalledTimes(4);
    for (const node of scene.nodes) {
      expect(record).toHaveBeenCalledWith('-direct next', node);
      expect(record).toHaveBeenCalledWith('-spread next', node);
    }
  } finally {
    dom.window.close();
  }
});
