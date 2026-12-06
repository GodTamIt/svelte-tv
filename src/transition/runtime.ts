// SPDX-License-Identifier: BSD-2-Clause

// The compiler rejects `transition:`, `in:` and `out:` under a custom
// renderer, so `scenePreprocess()` rewrites them into attributes and this module
// hands Svelte the same transition managers its DOM directives would. Svelte
// then holds outroing blocks, reverses interrupted transitions and keeps
// transitions local exactly as it does for the DOM. The hooks below are
// internal to Svelte, which is why package.json pins it to one version.

// @ts-expect-error Svelte publishes no types for its internals.
import { active_effect } from "svelte/internal/client";
import type { INode } from "@solidtv/renderer";
import { Config } from "../core/config.js";
import { afterLayout, type ElementNode } from "../core/elementNode.js";
import type { SceneTransition, SceneTransitionConfig, TransitionDirection, TransitionProps } from "./index.js";

// Svelte's effect flags (src/internal/client/constants.js).
const BLOCK_EFFECT = 1 << 4;
const REACTION_RAN = 1 << 15;
const EFFECT_TRANSPARENT = 1 << 16;

interface TransitionManager {
  is_global: boolean;
  in(): void;
  out(done?: () => void): void;
  stop(): void;
}

interface Effect {
  f: number;
  parent: Effect | null;
  nodes: { t: TransitionManager[] | null } | null;
}

interface Run {
  /** Progress from 0 (out of view) to 1 (in view). */
  t(): number;
  abort(): void;
}

export type TransitionSource = () => readonly [SceneTransition<any> | null | undefined, unknown?];

type Prop = keyof TransitionProps;

const now = () => (typeof performance === "undefined" ? Date.now() : performance.now());
const frame = (callback: () => void) =>
  typeof requestAnimationFrame === "function" ? requestAnimationFrame(callback) : setTimeout(callback, 16);
const linear = (t: number) => t;

/**
 * The renderer's handler for the attributes `scenePreprocess()` writes, which
 * Svelte sets as it builds the element, inside the branch that owns it.
 */
export function sceneTransition(node: ElementNode, key: string, source: TransitionSource): void {
  const effect = active_effect as Effect | null;
  if (!effect?.nodes) return;
  const direction = key.slice("transition-".length).replace("-global", "") as TransitionDirection;
  const global = key.endsWith("-global");
  const intro = direction !== "out";
  const outro = direction !== "in";
  // Kept while a run is live, so a reversal retraces the same path.
  let options: SceneTransitionConfig | undefined;
  let shown: TransitionProps | undefined;
  let introRun: Run | undefined;
  let outroRun: Run | undefined;
  // What the node had before an outro began holding it.
  let leaving: { skipFocus: unknown; suspended: boolean } | undefined;

  function config(to: "in" | "out"): SceneTransitionConfig {
    if (options) return options;
    const [fn, params] = source();
    const made = fn ? fn(node, params, { direction }) : {};
    return options = typeof made === "function" ? made({ direction: to }) : made;
  }

  function settle() {
    options = shown = undefined;
  }

  function run(t2: 0 | 1, counterpart: Run | undefined, finish: () => void): Run {
    const { delay = 0, duration = 0, easing = linear, hidden, tick } = config(t2 ? "in" : "out");
    const t1 = counterpart ? counterpart.t() : 1 - t2;
    counterpart?.abort();
    const delta = t2 - t1;
    const span = duration * Math.abs(delta);
    const ease = typeof easing === "function" ? easing : linear;
    const keys = hidden ? Object.keys(hidden) as Prop[] : [];
    if (hidden && !shown) {
      shown = {};
      for (const key of keys) shown[key] = node.lng[key] as number;
    }
    const lng = node.lng;
    // An intro from nothing must not show its final state for a frame.
    if (!counterpart && t2 === 1) for (const key of keys) lng[key] = hidden![key]!;

    const start = now();
    let aborted = false;
    let done = false;
    const progress = () => t1 + delta * ease(Math.min(Math.max((now() - start - delay) / span, 0), 1));
    const complete = () => {
      if (aborted || done) return;
      done = true;
      tick?.(t2, 1 - t2);
      finish();
    };
    const target = t2 ? shown : hidden;
    const backend = lng as { animateProp?: INode["animateProp"] };
    if (!span || !Config.animationsEnabled || !node.rendered || !backend.animateProp) {
      for (const key of keys) lng[key] = target![key]!;
      complete();
      return { t: () => t2, abort() {} };
    }

    const settings = { duration: span, delay, easing };
    const controllers = keys.map((key) => backend.animateProp!(key, target![key]!, settings));
    if (tick) {
      const loop = () => {
        if (aborted || done) return;
        const t = progress();
        tick(t, 1 - t);
        if (now() - start < delay + span) frame(loop);
        else complete();
      };
      frame(loop);
    } else if (!controllers.length) {
      setTimeout(complete, delay + span);
    }
    if (controllers.length) void Promise.all(controllers.map((c) => c.waitUntilStopped())).then(complete);
    return {
      t: () => (done ? t2 : progress()),
      abort() {
        if (done) return;
        aborted = true;
        for (const controller of controllers) controller.stop();
      },
    };
  }

  function emit(handler: ((this: ElementNode, node: ElementNode) => void) | undefined) {
    handler?.call(node, node);
  }

  const manager: TransitionManager = {
    is_global: global,
    in() {
      if (leaving) {
        node.skipFocus = leaving.skipFocus;
        if (!leaving.suspended) node._suspendAutofocus = false;
        leaving = undefined;
      }
      if (!intro) {
        outroRun?.abort();
        outroRun = undefined;
        if (shown) for (const key of Object.keys(shown) as Prop[]) node.lng[key] = shown[key]!;
        settle();
        return;
      }
      if (!outro) introRun?.abort();
      emit(node.onIntroStart);
      introRun = run(1, outroRun, () => {
        introRun = undefined;
        settle();
        emit(node.onIntroEnd);
      });
      outroRun = undefined;
    },
    out(done) {
      if (!outro) {
        done?.();
        settle();
        return;
      }
      // Like Svelte's `inert`: a leaving node gives up focus and takes no more.
      leaving ??= { skipFocus: node.skipFocus, suspended: node._suspendAutofocus };
      node.skipFocus = true;
      node._suspendAutofocus = true;
      emit(node.onOutroStart);
      outroRun = run(0, introRun, () => {
        emit(node.onOutroEnd);
        done?.();
      });
      introRun = undefined;
    },
    stop() {
      introRun?.abort();
      outroRun?.abort();
    },
  };

  (effect.nodes.t ??= []).push(manager);

  if (!intro) return;
  // A local intro plays only when its own block, not an ancestor's, created it.
  let play = global;
  if (!play) {
    let block = effect.parent;
    while (block && (block.f & EFFECT_TRANSPARENT) !== 0) {
      while ((block = block.parent)) if ((block.f & BLOCK_EFFECT) !== 0) break;
    }
    play = !block || (block.f & REACTION_RAN) !== 0;
  }
  // After layout, so the props it starts from are where the node settles.
  if (play) afterLayout(() => { if (!node.destroyed) manager.in(); });
}
