// SPDX-License-Identifier: Apache-2.0
// Modified for Svelte TV.

import type { ElementText } from "./intrinsicTypes.js";

export const NodeType = {
  Element: "element",
  TextNode: "textNode",
  Text: "text",
} as const;
export type NodeTypes = (typeof NodeType)[keyof typeof NodeType];

export class TextNode {
  // Assigned in the constructor, not class fields (design 3.6.5).
  declare readonly _type: "text";
  declare parent: ElementText | undefined;
  declare text: string;
  /** @internal The renderer's parent for it: an element, or a fragment it waits in. */
  declare _sceneParent: object | undefined;

  constructor(text: string) {
    this._type = "text";
    this.parent = undefined;
    this.text = text;
    this._sceneParent = undefined;
  }
}
