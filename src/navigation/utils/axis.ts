// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import type { ElementNode, NodeStyles } from "../../core/index.js";
import type { NavigableElement } from "../types.js";
import type { Scroller } from "./withScrolling.js";

export const rowStyles: NodeStyles = { display: "flex", gap: 30 };
export const columnStyles: NodeStyles = { display: "flex", flexDirection: "column", gap: 30 };

export function scrollToIndexWith(scroll: Scroller) {
  return function (this: ElementNode, index: number, options?: { noFocus?: boolean }) {
    const element = this as NavigableElement;
    const previous = element.selected;
    element.selected = index;
    scroll(index, element, undefined, previous === index ? undefined : previous);
    if (!options?.noFocus) element.children[index]?.setFocus();
  };
}
