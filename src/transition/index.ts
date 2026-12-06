// SPDX-License-Identifier: BSD-2-Clause

import { cubicOut, linear } from "svelte/easing";
import type { ElementNode } from "../core/elementNode.js";

/** An easing function, such as those `svelte/easing` exports. */
export type Easing = (t: number) => number;

/** The numeric props a transition can animate. */
export type TransitionProps = Partial<Record<
  "alpha" | "x" | "y" | "w" | "h" | "scale" | "scaleX" | "scaleY" | "rotation" | "color",
  number
>>;

/**
 * What a transition does, like Svelte's `TransitionConfig` with `hidden`
 * in place of `css`: the renderer animates between the node's own props and
 * these, so nothing runs per frame in JavaScript.
 */
export interface SceneTransitionConfig {
  delay?: number;
  duration?: number;
  easing?: Easing;
  /** The props of the node while it is out of view. */
  hidden?: TransitionProps;
  /** Called every frame with `t` from 0 (out) to 1 (in), for effects the props can't express. */
  tick?: (t: number, u: number) => void;
}

export type TransitionDirection = "in" | "out" | "both";

/**
 * A transition for `transition:`, `in:` and `out:` on scene elements. It runs
 * once the node is laid out, so `node.x` and friends are where it settles.
 * Return a function to choose the config at the moment it starts.
 */
export type SceneTransition<Params = undefined> = (
  node: ElementNode,
  params: Params,
  options: { direction: TransitionDirection },
) => SceneTransitionConfig | ((options: { direction: "in" | "out" }) => SceneTransitionConfig);

export interface FadeParams { delay?: number; duration?: number; easing?: Easing }

export function fade(_node: ElementNode, { delay = 0, duration = 400, easing = linear }: FadeParams = {}): SceneTransitionConfig {
  return { delay, duration, easing, hidden: { alpha: 0 } };
}

export interface FlyParams extends FadeParams { x?: number; y?: number; opacity?: number }

export function fly(
  node: ElementNode,
  { delay = 0, duration = 400, easing = cubicOut, x = 0, y = 0, opacity = 0 }: FlyParams = {},
): SceneTransitionConfig {
  return { delay, duration, easing, hidden: { x: node.x + x, y: node.y + y, alpha: (node.alpha ?? 1) * opacity } };
}

export interface ScaleParams extends FadeParams { start?: number; opacity?: number }

export function scale(
  node: ElementNode,
  { delay = 0, duration = 400, easing = cubicOut, start = 0, opacity = 0 }: ScaleParams = {},
): SceneTransitionConfig {
  return { delay, duration, easing, hidden: { scale: (node.scale ?? 1) * start, alpha: (node.alpha ?? 1) * opacity } };
}
