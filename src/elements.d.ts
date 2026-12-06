// SPDX-License-Identifier: BSD-2-Clause

import type { Snippet } from "svelte";
import type { ElementNode } from "./core/elementNode.js";
import type { NodeProps, TextProps } from "./core/intrinsicTypes.js";

type Dimensions = { width?: number; height?: number };
export type ViewProps = NodeProps & Dimensions;
export type TextComponentProps = Omit<TextProps, "children"> & Dimensions & {
  children?: Snippet | TextProps["children"];
};

type Forwarded = { _sceneProps?: Record<string, unknown> };
type SceneView = ViewProps & Forwarded;
type SceneText = TextComponentProps & Forwarded;

declare module "svelte/elements" {
  interface SvelteHTMLElements {
    node: SceneView;
  }
}

// SVG already declares view and text in SvelteHTMLElements.
declare global {
  namespace svelteHTML {
    function createElement(tag: "view" | "node", attrs: SceneView): ElementNode;
    function createElement(tag: "text", attrs: SceneText): ElementNode;
  }

  // Tools such as svelte-check type the node a directive receives by tag
  // name, through ElementTagNameMap, which takes an HTML tag over an SVG one.
  // The DOM library requires its entries to be elements, hence the
  // intersection; a scene tag is never an HTMLElement at runtime.
  interface HTMLElementTagNameMap {
    view: ElementNode & HTMLElement;
    text: ElementNode & HTMLElement;
    node: ElementNode & HTMLElement;
  }
}
