// SPDX-License-Identifier: BSD-2-Clause
// Adapted from SolidTV's DOM font-loading tests.
// @vitest-environment jsdom

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadFontToDom } from '../../src/core/dom-renderer/domRenderer.js';

// The renderer's font descriptors accept `fontFamily` as an array to register
// one file under several names. Passing that array straight to `FontFace`
// would stringify it into a single bogus family ("Roboto,Roboto500"), so the
// DOM path has to fan it out into one face per name.

class FakeFontFace {
  static created: FakeFontFace[] = [];
  constructor(
    public family: string,
    public source: string,
  ) {
    FakeFontFace.created.push(this);
  }
  load(): Promise<FakeFontFace> {
    return Promise.resolve(this);
  }
}

describe('loadFontToDom', () => {
  let added: FakeFontFace[];
  let originalFontFace: unknown;
  let originalFontsDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    added = [];
    FakeFontFace.created = [];
    originalFontFace = (globalThis as unknown as { FontFace: unknown })
      .FontFace;
    (globalThis as unknown as { FontFace: unknown }).FontFace = FakeFontFace;

    // Capture the whole descriptor, not just the value: jsdom has no
    // `document.fonts` at all, so there may be nothing here to put back.
    originalFontsDescriptor = Object.getOwnPropertyDescriptor(
      document,
      'fonts',
    );
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      writable: true,
      value: { add: (f: FakeFontFace) => added.push(f) },
    });
  });

  afterEach(() => {
    (globalThis as unknown as { FontFace: unknown }).FontFace =
      originalFontFace;

    // Restore the whole descriptor so subsequent tests can replace it.
    if (originalFontsDescriptor !== undefined) {
      Object.defineProperty(document, 'fonts', originalFontsDescriptor);
    } else {
      delete (document as unknown as { fonts?: unknown }).fonts;
    }
  });

  it('registers a single family name', () => {
    loadFontToDom({ fontFamily: 'Roboto', fontUrl: 'roboto.woff2' });

    expect(added.map((f) => f.family)).toEqual(['Roboto']);
    expect(added[0]!.source).toBe('url(roboto.woff2)');
  });

  it('registers one face per name when given an alias list', () => {
    loadFontToDom({
      fontFamily: ['Roboto', 'Roboto500'],
      fontUrl: 'roboto.woff2',
    });

    expect(added.map((f) => f.family)).toEqual(['Roboto', 'Roboto500']);
    // Same URL for both — the browser dedupes the actual download.
    expect(added.every((f) => f.source === 'url(roboto.woff2)')).toBe(true);
  });

  it('does nothing without a font url', () => {
    loadFontToDom({ fontFamily: 'Roboto' });

    expect(added).toEqual([]);
    expect(FakeFontFace.created).toEqual([]);
  });

  it('survives an engine with no FontFace', () => {
    (globalThis as unknown as { FontFace: unknown }).FontFace = undefined;

    expect(() =>
      loadFontToDom({ fontFamily: 'Roboto', fontUrl: 'roboto.woff2' }),
    ).not.toThrow();
    expect(added).toEqual([]);
  });

  it('swallows a failed load rather than rejecting unhandled', async () => {
    vi.spyOn(FakeFontFace.prototype, 'load').mockRejectedValueOnce(
      new Error('network'),
    );

    loadFontToDom({ fontFamily: 'Roboto', fontUrl: 'roboto.woff2' });

    // Give the rejection a turn to surface if it were unhandled.
    await new Promise((r) => setTimeout(r, 0));
    expect(added.map((f) => f.family)).toEqual(['Roboto']);
  });
});

// Exercise document.fonts outside the suite above, without its stand-in.
describe('loadFontToDom global cleanup', () => {
  it('leaves document.fonts assignable for other test files', () => {
    const before = Object.getOwnPropertyDescriptor(document, 'fonts');
    expect(before === undefined || before.writable === true).toBe(true);

    expect(() => {
      (document as unknown as { fonts?: unknown }).fonts = { add: () => {} };
    }).not.toThrow();

    // ...and put it back, so this guard is itself side-effect free.
    if (before !== undefined) {
      Object.defineProperty(document, 'fonts', before);
    } else {
      delete (document as unknown as { fonts?: unknown }).fonts;
    }
  });
});
