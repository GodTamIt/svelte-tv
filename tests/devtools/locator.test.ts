// SPDX-License-Identifier: BSD-2-Clause

// @vitest-environment jsdom

import * as v from 'vitest';
import { ElementNode } from '../../src/core/elementNode.js';
import { findSceneNode } from '../../src/devtools/index.js';

v.test('finds the nearest inspector-linked DOM ancestor', () => {
  const outer = document.createElement('div');
  const inner = document.createElement('div');
  const target = document.createElement('span');
  const scene = new ElementNode('view');
  const child = new ElementNode('text');
  outer.element = scene;
  outer.append(inner);
  inner.append(target);

  v.expect(findSceneNode(target)).toBe(scene);
  inner.element = child;
  v.expect(findSceneNode(target)).toBe(child);
  v.expect(findSceneNode(document.createElement('div'))).toBeNull();
  v.expect(findSceneNode(null)).toBeNull();
});
