// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import type { Snippet } from "svelte";
import type { ElementNode, NewOmit, NodeProps, NodeStyles } from "../core/index.js";
import type { KeyHandler } from "../core/focusManager.js";

export type OnSelectedChanged = (
  this: NavigableElement,
  index: number,
  element: NavigableElement,
  active: ElementNode,
  lastIndex?: number,
) => void;

export interface NavigableProps extends NewOmit<NodeProps, "children" | "ref"> {
  children?: Snippet;
  ref?: (node: ElementNode) => void;
  onSelectedChanged?: OnSelectedChanged;
  scroll?: "always" | "none" | "edge" | "auto" | "center" | "bounded";
  scrollIndex?: number;
  scrollStopLast?: boolean;
  selected?: number;
  offset?: number;
  plinko?: boolean;
  wrap?: boolean;
  onScrolled?: (element: NavigableElement, offset: number, isInitial: boolean) => void;
  transitionUp?: NodeStyles["transition"];
  transitionDown?: NodeStyles["transition"];
  transitionLeft?: NodeStyles["transition"];
  transitionRight?: NodeStyles["transition"];
}

export type NavigableElement = ElementNode & Pick<NavigableProps,
  "onSelectedChanged" | "scroll" | "scrollIndex" | "scrollStopLast" | "offset" | "plinko" | "wrap" |
  "onScrolled" | "transitionUp" | "transitionDown" | "transitionLeft" | "transitionRight"
> & {
  selected: number;
  cursor?: number;
  scrollToIndex: (index: number, options?: { noFocus?: boolean }) => void;
};

export interface NavigableStyleProperties {
  scrollIndex?: number;
  itemSpacing?: NodeStyles["gap"];
  itemTransition?: NodeStyles["transition"];
}

export interface ColumnProps extends NavigableProps, NavigableStyleProperties {
  onUp?: KeyHandler;
  onDown?: KeyHandler;
}

export interface RowProps extends NavigableProps, NavigableStyleProperties {
  onLeft?: KeyHandler;
  onRight?: KeyHandler;
}

export type VirtualProps<T> = NewOmit<RowProps, "children"> & {
  each: readonly T[] | undefined | null | false;
  /** Stable item identity for focus and page restoration; unique within this list. */
  getKey?: (item: T) => string | number;
  displaySize: number;
  bufferSize?: number;
  skipInitialWrap?: boolean;
  onEndReached?: () => void;
  onEndReachedThreshold?: number;
  debugInfo?: boolean;
  /** @deprecated Window shifts always use the unscaled slot size. */
  factorScale?: boolean;
  uniformSize?: boolean;
  children: Snippet<[T, number]>;
};

export type VirtualGridProps<T> = NewOmit<RowProps, "children"> & {
  each: readonly T[] | undefined | null | false;
  /** Stable item identity for focus and page restoration; unique within this list. */
  getKey?: (item: T) => string | number;
  columns: number;
  rows?: number;
  buffer?: number;
  onEndReached?: () => void;
  onEndReachedThreshold?: number;
  children: Snippet<[T, number]>;
};

export interface GridItemProps<T> {
  item: T;
  index: number;
  width: number;
  height: number;
  x: number;
  y: number;
}

export interface GridProps<T> extends NewOmit<NavigableProps, "children" | "scroll" | "onSelectedChanged"> {
  items: readonly T[];
  children: Snippet<[GridItemProps<T>]>;
  itemHeight?: number;
  itemWidth?: number;
  itemOffset?: number;
  columns?: number;
  looping?: boolean;
  scroll?: "auto" | "edge" | "none";
  onSelectedChanged?: (index: number, grid: ElementNode, element?: ElementNode) => void;
}
