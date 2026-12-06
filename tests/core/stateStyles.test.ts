// SPDX-License-Identifier: BSD-2-Clause

import { expect, it } from "vitest";
import { ElementNode } from "../../src/core/elementNode.js";

it("restores a prop set on the node when a state that overrode it ends", () => {
  const node = new ElementNode("view");
  node.color = 0xff0000ff;
  node.alpha = 0.5;
  node.$focus = { color: 0x0000ffff };
  node.$active = { color: 0x00ff00ff, alpha: 1 };

  node.states.add("$focus");
  expect(node.color).toBe(0x0000ffff);
  node.states.add("$active");
  expect([node.color, node.alpha]).toEqual([0x00ff00ff, 1]);
  node.states.remove("$active");
  expect([node.color, node.alpha]).toEqual([0x0000ffff, 0.5]);
  node.states.remove("$focus");
  expect([node.color, node.alpha]).toEqual([0xff0000ff, 0.5]);
});

it("still falls back to the style for a prop the node never set", () => {
  const node = new ElementNode("view");
  node.style = { color: 0x111111ff };
  node.$focus = { color: 0x0000ffff };
  node.states.add("$focus");
  node.states.remove("$focus");
  expect(node.color).toBe(0x111111ff);
});
