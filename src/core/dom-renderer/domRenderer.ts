// SPDX-License-Identifier: Apache-2.0
// Modified for Svelte TV.
// Ported from SolidTV's experimental DOM renderer; browser probes are lazy.

import * as lng from "../../engine/index.js";

import { EventEmitter } from "../../engine/utils.js";
import type { VectorData } from "../../vector.js";
import { Config } from "../config.js";
import { clearFocusForStage } from "../focusManager.js";
import type { FontLoadOptions } from "../intrinsicTypes.js";
import type {
  DomRendererMainSettings,
  ExtractProps,
  IRendererMain,
  IRendererNode,
  IRendererNodeProps,
  IRendererShader,
  IRendererStage,
  IRendererTextNode,
  IRendererTextNodeProps,
} from "./domRendererTypes.js";
import {
  applyEasing,
  applySubTextureScaling,
  buildGradientStops,
  colorToRgba,
  compactString,
  computeLegacyObjectFit,
  computeRenderStateForNode,
  getNodeLineHeight,
  interpolateProp,
  isRenderStateInBounds,
  nodeHasTextureSource,
} from "./domRendererUtils.js";
import { DOMVector } from "./domRendererVector.js";

let supportsObjectFit = false;
let supportsObjectPosition = false;
let supportsMixBlendMode = false;
let supportsStandardMask = false;
let supportsWebkitMask = false;
let supportsCssMask = false;

function detectStyleSupport(doc: Document) {
  const style = doc.documentElement?.style ?? {};
  supportsObjectFit = "objectFit" in style;
  supportsObjectPosition = "objectPosition" in style;
  supportsMixBlendMode = "mixBlendMode" in style;
  supportsStandardMask = "maskImage" in style;
  supportsWebkitMask = "webkitMaskImage" in style;
  supportsCssMask = supportsStandardMask || supportsWebkitMask;
}

/*
 Animations
*/

// Started and not yet stopped, paused ones included so teardown reaches them.
const animationTasks = new Set<AnimationController>();
const nodeAnimationTasks = new WeakMap<DOMNode, Set<AnimationController>>();
const frameAnimationTasks: (AnimationController | undefined)[] = [];
let animationFrame: number | undefined;
let animationTimer: ReturnType<typeof setTimeout> | undefined;
let animationFrameNumber = 0;

function hasRunningAnimation() {
  for (const task of animationTasks) {
    if (task.pausedTime == null) return true;
  }
  return false;
}

function requestAnimationUpdate() {
  if (
    animationFrame !== undefined ||
    animationTimer !== undefined ||
    !hasRunningAnimation()
  ) return;
  if (
    typeof requestAnimationFrame === "function" &&
    typeof cancelAnimationFrame === "function"
  ) {
    animationFrame = requestAnimationFrame(updateAnimations);
  } else {
    animationTimer = setTimeout(() => updateAnimations(performance.now()), 16);
  }
}

function stopAnimationsForStage(stage: IRendererStage) {
  for (const task of animationTasks) {
    if (task.node.stage === stage) task.stop();
  }
}

function cancelIdleAnimationUpdate() {
  if (!hasRunningAnimation()) {
    if (animationFrame !== undefined) cancelAnimationFrame(animationFrame);
    if (animationTimer !== undefined) clearTimeout(animationTimer);
    animationFrame = animationTimer = undefined;
  }
}

function updateAnimations(time: number) {
  animationFrame = animationTimer = undefined;
  const frame = ++animationFrameNumber;

  // Keep insertion order without picking up work started by viewport listeners.
  let count = 0;
  for (const task of animationTasks) {
    if (task.state === "running") frameAnimationTasks[count++] = task;
  }
  try {
    for (let i = 0; i < count; i++) {
      const task = frameAnimationTasks[i]!;
      if (task.state === "running" && task.lastStartFrame !== frame) {
        task.step(time);
      }
    }
  } finally {
    for (let i = 0; i < count; i++) frameAnimationTasks[i] = undefined;
  }

  requestAnimationUpdate();
}

// The per-axis and per-side props are the ones painted; `scale` itself
// defaults to null, which would animate from 0.
const animationPropGroups: Record<string, string[] | undefined> = {
  scale: ["scaleX", "scaleY"],
  mount: ["mountX", "mountY"],
  pivot: ["pivotX", "pivotY"],
  color: [
    "color",
    "colorTop",
    "colorBottom",
    "colorLeft",
    "colorRight",
    "colorTl",
    "colorTr",
    "colorBl",
    "colorBr",
  ],
};

const animationBoundsProps = new Set(["x", "y", "w", "h", "mountX", "mountY"]);

class AnimationController implements lng.IAnimationController {
  state: lng.AnimationControllerState = "stopped";

  stopPromise: Promise<void> | null = null;
  stopResolve: (() => void) | null = null;

  private propsStart: Record<string, number> = {};
  private propsEnd: Record<string, number> = {};
  private readonly affectsBounds: boolean = false;
  private readonly settings: lng.AnimationSettings;
  private lastUpdateTime = 0;
  private lastRunTime: number;
  private delayLeft: number;
  private activeTime = 0;
  private iteration = 0;
  private reversed = false;
  pausedTime: number | null = null;
  lastStartFrame = 0;

  constructor(
    public node: DOMNode,
    props: Partial<lng.AnimateProps>,
    rawSettings: Partial<lng.AnimationSettings>,
  ) {
    this.settings = {
      duration: rawSettings.duration ?? 300,
      delay: rawSettings.delay ?? 0,
      easing: rawSettings.easing ?? "linear",
      loop: rawSettings.loop ?? false,
      repeat: rawSettings.repeat ?? 1,
      repeatDelay: rawSettings.repeatDelay ?? 0,
      stopMethod: rawSettings.stopMethod ?? false,
      adaptiveDuration: rawSettings.adaptiveDuration ?? false,
    };
    this.delayLeft = this.settings.delay;
    this.lastRunTime = this.settings.adaptiveDuration ? performance.now() : 0;

    for (const [prop, value] of Object.entries(props)) {
      if (value != null && typeof value === "number") {
        for (const key of animationPropGroups[prop] ?? [prop]) {
          this.propsStart[key] = (node.props as any)[key];
          this.propsEnd[key] = value;
          if (animationBoundsProps.has(key)) this.affectsBounds = true;
        }
      }
    }
  }

  step(time: number) {
    let delta = time - this.lastUpdateTime;
    if (delta < 0) return;
    this.lastUpdateTime = time;
    if (this.delayLeft > 0) {
      this.delayLeft -= delta;
      if (this.delayLeft >= 0) return;
      delta = -this.delayLeft;
      this.delayLeft = 0;
    }
    this.activeTime += delta;

    const { duration, delay, loop, repeat, repeatDelay, stopMethod } = this.settings;
    if (this.activeTime < duration) {
      this.writeProgress(this.activeTime / duration);
      return;
    }

    const reverses = stopMethod === "reverse";
    if (loop) {
      // A loop carries the frame's overshoot into the next lap; finite legs don't.
      this.activeTime = duration > 0 ? this.activeTime % duration : 0;
      this.delayLeft = delay;
      if (reverses) this.reversed = !this.reversed;
      this.writeProgress(duration > 0 ? this.activeTime / duration : 0);
      return;
    }

    Object.assign(this.node.props, this.reversed ? this.propsStart : this.propsEnd);
    // Bounds updates can retarget this controller from a render-state listener.
    this.activeTime = 0;
    if (reverses && !this.reversed) {
      this.reversed = true;
      this.delayLeft = delay;
    } else if (this.iteration < repeat - 1) {
      this.reversed = false;
      this.iteration++;
      this.delayLeft = repeatDelay;
    } else {
      this.stop();
    }
    this.updateStyles();
  }

  private writeProgress(progress: number) {
    const starts = this.reversed ? this.propsEnd : this.propsStart;
    const ends = this.reversed ? this.propsStart : this.propsEnd;
    if (progress === 0) {
      Object.assign(this.node.props, starts);
    } else {
      const t = applyEasing(this.settings.easing, progress);
      for (const prop in ends) {
        (this.node.props as any)[prop] = interpolateProp(
          prop,
          starts[prop]!,
          ends[prop]!,
          t,
        );
      }
    }
    this.updateStyles();
  }

  private updateStyles() {
    if (this.affectsBounds) {
      this.node.boundsDirty = true;
      this.node.markChildrenBoundsDirty();
    }
    updateNodeStyles(this.node);
  }

  start() {
    if (this.state === "running") return this;
    this.lastStartFrame = animationFrameNumber;
    const now = performance.now();
    if (this.pausedTime != null) {
      this.lastUpdateTime += now - this.pausedTime;
      this.pausedTime = null;
    } else {
      this.lastUpdateTime = now;
    }
    this.state = "running";
    animationTasks.add(this);
    let tasks = nodeAnimationTasks.get(this.node);
    if (!tasks) nodeAnimationTasks.set(this.node, tasks = new Set());
    tasks.add(this);
    requestAnimationUpdate();
    return this;
  }
  pause() {
    if (this.state !== "running") return this;
    this.pausedTime = performance.now();
    this.state = "paused";
    cancelIdleAnimationUpdate();
    return this;
  }
  stop() {
    if (animationTasks.delete(this)) {
      const tasks = nodeAnimationTasks.get(this.node)!;
      tasks.delete(this);
      if (tasks.size === 0) nodeAnimationTasks.delete(this.node);
      cancelIdleAnimationUpdate();
    }
    this.pausedTime = null;
    this.state = "stopped";
    this.delayLeft = this.settings.delay;
    this.activeTime = this.iteration = 0;
    this.reversed = false;
    if (this.stopResolve) {
      this.stopResolve();
      this.stopResolve = null;
      this.stopPromise = null;
    }
    return this;
  }
  restore() {
    return this;
  }
  retarget(value: number, settings: Partial<lng.AnimationSettings>) {
    for (const key in this.propsEnd) {
      this.propsStart[key] = (this.node.props as any)[key];
      this.propsEnd[key] = value;
    }
    const now = performance.now();
    if (settings.adaptiveDuration === true) {
      const elapsed = Math.max(0, now - this.lastRunTime);
      this.lastRunTime = now;
      this.settings.duration = Math.min(
        elapsed,
        settings.duration ?? this.settings.duration,
      );
    }
    // WebGL keeps any delay left from the interrupted leg.
    this.lastStartFrame = animationFrameNumber;
    this.lastUpdateTime = this.pausedTime ?? now;
    this.activeTime = this.iteration = 0;
    this.reversed = false;
  }
  waitUntilStopped() {
    // As in the WebGL renderer, an animation that is not running has nothing
    // to wait for.
    if (this.state === "stopped") return Promise.resolve();
    this.stopPromise ??= new Promise((resolve) => {
      this.stopResolve = resolve;
    });
    return this.stopPromise;
  }
  on() {
    return this;
  }
  once() {
    return this;
  }
  off() {
    return this;
  }
  emit() {
    return this;
  }
}

function animate(
  this: DOMNode,
  props: Partial<lng.AnimateProps>,
  settings: Partial<lng.AnimationSettings>,
): lng.IAnimationController {
  return new AnimationController(this, props, settings);
}

type PropAnimation = {
  controller: AnimationController;
  settings: Partial<lng.AnimationSettings>;
};

const propAnimations = new WeakMap<DOMNode, Map<string, PropAnimation>>();

// Transitions animate one prop at a time. As in the WebGL Node, a new value
// takes over the prop's running animation so two never fight over it: the
// same settings object retargets it, other settings replace it.
function animateProp(
  this: DOMNode,
  name: string,
  value: number,
  settings: Partial<lng.AnimationSettings> = {},
): lng.IAnimationController {
  let animations = propAnimations.get(this);
  if (!animations) propAnimations.set(this, animations = new Map());
  const existing = animations.get(name);
  if (existing) {
    if (existing.settings === settings) {
      existing.controller.retarget(value, settings);
      return existing.controller.start();
    }
    existing.controller.stop();
  }
  const controller = new AnimationController(this, { [name]: value }, settings);
  animations.set(name, { controller, settings });
  return controller.start();
}

/*
  Node Properties
*/

const elMap = new WeakMap<DOMNode, HTMLElement>();

function updateNodeParent(node: DOMNode | DOMText) {
  const parent = node.props.parent;
  if (parent instanceof DOMNode) {
    elMap.get(parent)!.appendChild(node.div);
  } else {
    node.div.parentNode?.removeChild(node.div);
  }
}

/**
 * Builds the CSS transform string from node props (x, y, rotation, scale, mount).
 * Returns an empty string if no transform is needed.
 */
function buildTransformCSS(props: IRendererNodeProps): string {
  const transforms: string[] = [];

  const { x, y } = props;
  const hasMountX = props.mountX != null && props.mountX !== 0;
  const hasMountY = props.mountY != null && props.mountY !== 0;

  if (x !== 0) transforms.push(`translateX(${x}px)`);
  if (hasMountX) transforms.push(`translateX(${-props.mountX * 100}%)`);

  if (y !== 0) transforms.push(`translateY(${y}px)`);
  if (hasMountY) transforms.push(`translateY(${-props.mountY * 100}%)`);

  if (props.rotation !== 0) transforms.push(`rotate(${props.rotation}rad)`);

  if (props.scaleX === props.scaleY) {
    if (props.scaleX !== 1) transforms.push(`scale(${props.scaleX})`);
  } else {
    if (props.scaleX !== 1) transforms.push(`scaleX(${props.scaleX})`);
    if (props.scaleY !== 1) transforms.push(`scaleY(${props.scaleY})`);
  }

  return transforms.join(" ");
}

/**
 * Fast path for transform-only updates (x, y, rotation, scale, mount).
 * Skips full style rebuild but still re-evaluates viewport bounds for nodes
 * with a texture source to drive lazy image load/unload during scroll.
 */
function updateTransformOnly(node: DOMNode | DOMText): void {
  const transform = buildTransformCSS(node.props);
  const s = node.div.style;

  if (transform.length > 0) {
    s.transform = `${transform}`;
  } else {
    s.transform = "";
  }

  updateRenderStateIfNeeded(node);
}

/**
 * Recomputes the viewport bounds state for a node with a texture source and,
 * if changed, triggers lazy image load or unload via updateRenderState.
 */
function updateRenderStateIfNeeded(node: DOMNode | DOMText): void {
  if (!(node instanceof DOMNode) || node === node.stage.root) return;
  const hasImageSource = node.props.vector != null || nodeHasTextureSource(node);
  if (hasImageSource && node.boundsDirty) {
    const next = computeRenderStateForNode(node);
    if (next != null) {
      node.updateRenderState(next);
    }
    node.boundsDirty = false;
  } else if (!hasImageSource) {
    node.boundsDirty = false;
  }
}

function applyLegacyObjectFit(
  node: DOMNode,
  img: HTMLImageElement,
  srcPos: InstanceType<lng.TextureMap["SubTexture"]>["props"] | null,
): void {
  const resizeMode = node.props.textureOptions?.resizeMode;
  const clipX =
    resizeMode?.type !== "contain" && resizeMode?.clipX
      ? resizeMode?.clipX
      : 0.5;
  const clipY =
    resizeMode?.type !== "contain" && resizeMode?.clipY
      ? resizeMode?.clipY
      : 0.5;
  computeLegacyObjectFit(
    node,
    img,
    resizeMode,
    clipX,
    clipY,
    srcPos,
    supportsObjectFit,
    supportsObjectPosition,
  );
}

function removeNodeImage(node: DOMNode) {
  node.lazyImagePendingSrc = null;
  node.lazyImageSubTextureProps = null;
  node.imageLoading = false;
  const img = node.imgEl;
  if (!img) return;
  // A result for this image may already be queued.
  node.imgEl = undefined;
  img.removeAttribute("src");
  img.remove();
}

function removeNodeVector(node: DOMNode) {
  const layer = node.vectorLayer;
  if (!layer) return;
  node.vectorLayer = undefined;
  layer.svg.parentNode?.removeChild(layer.svg);
}

function updateNodeVector(node: DOMNode, radiusStyle: string) {
  const { vector, color } = node.props;
  if (vector == null || node.destroyed) {
    removeNodeVector(node);
    return;
  }

  let layer = node.vectorLayer;
  if (layer?.source !== vector) {
    removeNodeVector(node);
    layer = node.vectorLayer = new DOMVector(node.div.ownerDocument, vector);
    node.div.insertBefore(layer.svg, node.div.firstChild);
  }
  layer.tint(color);
  layer.layout(node.props.w, node.props.h, node.props.textureOptions, radiusStyle);
}

function updateNodeStyles(node: DOMNode | DOMText) {
  const { props } = node;

  let style = `position: absolute; z-index: ${props.zIndex};`;

  if (props.alpha !== 1) style += `opacity: ${props.alpha};`;
  if (props.displayNone === true) style += "display: none;";

  if (Array.isArray(props.clipping)) {
    // [top, right, bottom, left] margins grow the clip box past the node's
    // bounds, as in the WebGL renderer. Legacy `clip` (every node is absolute)
    const [t, r, b, l] = props.clipping;
    style += `clip: rect(${-t}px, ${props.w + r}px, ${props.h + b}px, ${-l}px);`;
  } else if (props.clipping) {
    style += `overflow: hidden;`;
  }

  // Transform
  {
    const transform = buildTransformCSS(props);
    if (transform.length > 0) {
      style += `transform: ${transform};`;
    }
    // CSS rotates and scales about the center by default, as pivot 0.5 does.
    if (props.pivotX !== 0.5 || props.pivotY !== 0.5) {
      style += `transform-origin: ${props.pivotX * 100}% ${props.pivotY * 100}%;`;
    }
  }

  // <Text>
  if (node instanceof DOMText) {
    const textProps = node.props;

    if (textProps.color != null && textProps.color !== 0) {
      style += `color: ${colorToRgba(textProps.color)};`;
    }
    if (textProps.fontFamily) {
      style += `font-family: ${textProps.fontFamily};`;
    }
    if (textProps.fontSize) {
      style += `font-size: ${textProps.fontSize}px;`;
    }
    if (textProps.fontStyle !== "normal") {
      style += `font-style: ${textProps.fontStyle};`;
    }
    if (textProps.fontWeight !== "normal") {
      style += `font-weight: ${textProps.fontWeight};`;
    }
    if (textProps.fontStretch && textProps.fontStretch !== "normal") {
      style += `font-stretch: ${textProps.fontStretch};`;
    }
    if (textProps.lineHeight) {
      style += `line-height: ${textProps.lineHeight}px;`;
    }
    if (textProps.letterSpacing) {
      style += `letter-spacing: ${textProps.letterSpacing}px;`;
    }
    if (textProps.textAlign !== "left") {
      style += `text-align: ${textProps.textAlign};`;
    }

    let maxLines = textProps.maxLines || Infinity;
    switch (textProps.contain) {
      case "width":
        if (textProps.maxWidth && textProps.maxWidth > 0) {
          if (node.textAlign === "center") {
            style += `width: ${textProps.maxWidth}px;`;
          } else {
            style += `max-width: ${textProps.maxWidth}px;`;
          }
          style += `overflow: hidden;`;
        } else {
          style += `width: 100%;`;
        }
        break;
      case "both": {
        const lineHeight = getNodeLineHeight(textProps);
        const widthConstraint =
          textProps.maxWidth && textProps.maxWidth > 0
            ? `${textProps.maxWidth}px`
            : `100%`;
        const heightConstraint =
          textProps.maxHeight && textProps.maxHeight > 0
            ? textProps.maxHeight
            : props.h;

        let height = heightConstraint || 0;
        if (height > 0) {
          const maxLinesByHeight = Math.max(1, Math.floor(height / lineHeight));
          maxLines = Math.min(maxLines, maxLinesByHeight);
          height = Math.max(lineHeight, maxLines * lineHeight);
        } else {
          maxLines = Number.isFinite(maxLines) ? Math.max(1, maxLines) : 1;
          height = maxLines * lineHeight;
        }

        style += `width: ${widthConstraint}; height: ${height}px; overflow: hidden;`;
        break;
      }
      case "none":
        style += `width: -webkit-max-content;`;
        style += `width: max-content;`;
        break;
    }

    style += `white-space: pre-wrap;`;

    if (maxLines !== Infinity) {
      // https://stackoverflow.com/a/13924997
      style += `display: -webkit-box;
        overflow: hidden;
        -webkit-line-clamp: ${maxLines};
        line-clamp: ${maxLines};
        -webkit-box-orient: vertical;`;
    }

    if (textProps.offsetY != null && textProps.offsetY !== 0) {
      style += `margin-top: ${textProps.offsetY}px;`;
    }

    if (textProps.wordBreak) {
      const wb = textProps.wordBreak as string;
      if (wb !== "normal") {
        if (wb === "break-all") {
          style += `word-break: break-all;`;
        } else if (wb === "keep-all") {
          style += `word-break: keep-all;`;
        } else if (wb === "break-word") {
          style += `word-wrap: break-word; overflow-wrap: break-word;`;
        } else {
          style += `overflow-wrap: break-word;`;
        }
      }
    }

    // if (node.overflowSuffix) style += `overflow-suffix: ${node.overflowSuffix};`
    // if (node.verticalAlign) style += `vertical-align: ${node.verticalAlign};`
  }
  // <Node>
  else {
    if (props.w !== 0) style += `width: ${props.w < 0 ? 0 : props.w}px;`;
    if (props.h !== 0) style += `height: ${props.h}px;`;

    const vGradient =
      props.colorBottom !== props.colorTop
        ? `linear-gradient(to bottom, ${colorToRgba(props.colorTop)}, ${colorToRgba(props.colorBottom)})`
        : null;

    const hGradient =
      props.colorLeft !== props.colorRight
        ? `linear-gradient(to right, ${colorToRgba(props.colorLeft)}, ${colorToRgba(props.colorRight)})`
        : null;

    const gradient =
      vGradient && hGradient
        ? `${vGradient}, ${hGradient}`
        : vGradient || hGradient;

    let srcImg: string | null = null;
    let srcPos: null | InstanceType<lng.TextureMap["SubTexture"]>["props"] =
      null;
    let rawImgSrc: string | null = null;

    if (props.vector == null) {
      if (props.texture?.type === lng.TextureType.subTexture) {
        const texture = props.texture as InstanceType<
          lng.TextureMap["SubTexture"]
        >;
        srcPos = texture.props;
        rawImgSrc = (texture.props.texture as any).props.src;
      } else if (typeof props.src === "string") {
        // Renderer 1.8 widened `src` to `string | Blob | ImageData`; the DOM
        // renderer only paints string URLs.
        rawImgSrc = props.src;
      }
    }

    if (rawImgSrc) {
      srcImg = `url(${rawImgSrc})`;
    }

    let bgStyle = "";
    let borderStyle = "";
    let radiusStyle = "";
    let maskStyle = "";
    let needsBackgroundLayer = false;
    let imgStyle = "";
    let hasDivBgTint = false;

    let hasTint = false;
    if (rawImgSrc) {
      hasTint = props.color !== 0xffffffff && props.color !== 0x00000000;

      if (hasTint) {
        bgStyle += `background-color: ${colorToRgba(props.color)};`;
        if (srcImg) {
          maskStyle += `mask-image: ${srcImg};`;
          if (srcPos !== null) {
            maskStyle += `mask-position: -${srcPos.x}px -${srcPos.y}px;`;
          } else {
            maskStyle += `mask-size: 100% 100%;`;
          }
          hasDivBgTint = true;
        }
      } else {
        if (gradient) {
          // use gradient as a mask when no tint is applied
          maskStyle += `mask-image: ${gradient};`;
        }
        if (props.placeholderColor !== 0) {
          bgStyle += `background-color: ${colorToRgba(props.placeholderColor)};`;
        }
      }

      const imgStyleParts = [
        "position: absolute",
        "top: 0",
        "left: 0",
        "right: 0",
        "bottom: 0",
        "display: block",
        "pointer-events: none",
        `opacity: ${node.imageLoading ? 0 : 1}`,
        "transition: opacity 100ms linear",
      ];

      if (props.textureOptions.resizeMode?.type) {
        const resizeMode = props.textureOptions.resizeMode;
        imgStyleParts.push("width: 100%");
        imgStyleParts.push("height: 100%");
        imgStyleParts.push(`object-fit: ${resizeMode.type}`);

        // Handle clipX and clipY for object-position
        const clipX = (resizeMode as any).clipX ?? 0.5;
        const clipY = (resizeMode as any).clipY ?? 0.5;
        imgStyleParts.push(`object-position: ${clipX * 100}% ${clipY * 100}%`);
      } else if (srcPos !== null) {
        imgStyleParts.push("width: auto");
        imgStyleParts.push("height: auto");
        imgStyleParts.push("object-fit: none");
        imgStyleParts.push(`object-position: -${srcPos.x}px -${srcPos.y}px`);
      } else if (props.w && !props.h) {
        imgStyleParts.push("width: 100%");
        imgStyleParts.push("height: auto");
      } else if (props.h && !props.w) {
        imgStyleParts.push("width: auto");
        imgStyleParts.push("height: 100%");
      } else {
        imgStyleParts.push("width: 100%");
        imgStyleParts.push("height: 100%");
        imgStyleParts.push("object-fit: fill");
      }
      if (hasTint) {
        if (supportsMixBlendMode) {
          imgStyleParts.push("mix-blend-mode: multiply");
        } else {
          imgStyleParts.push("opacity: 1");
        }
      }

      imgStyle = imgStyleParts.join("; ") + ";";
    } else if (props.vector == null) {
      if (gradient) {
        bgStyle += `background-image: ${gradient};`;
        bgStyle += `background-repeat: no-repeat;`;
        bgStyle += `background-size: 100% 100%;`;
      } else if (props.color !== 0) {
        bgStyle += `background-color: ${colorToRgba(props.color)};`;
      }
    }

    if (props.shader?.props != null) {
      const shaderProps = props.shader.props;

      const borderWidth = shaderProps["border-w"];
      const borderColor = shaderProps["border-color"];
      const borderGap = shaderProps["border-gap"] ?? 0;
      const borderAlign = shaderProps["border-align"] ?? "inside";
      const radius = shaderProps["radius"];

      // Border
      const borderWidthIsNumber = typeof borderWidth === "number";
      const borderWidthIsArray = Array.isArray(borderWidth);
      const borderWidthHasValue =
        (borderWidthIsNumber && borderWidth !== 0) ||
        (borderWidthIsArray &&
          (borderWidth as number[]).some(
            (w) => typeof w === "number" && w !== 0,
          ));

      if (
        borderWidthHasValue &&
        typeof borderColor === "number" &&
        borderColor !== 0
      ) {
        const rgbaColor = colorToRgba(borderColor);

        if (borderWidthIsNumber) {
          let insideWidth = 0;
          let outsideWidth = 0;

          if (borderAlign === "inside") {
            insideWidth = borderWidth;
          } else if (borderAlign === "center") {
            insideWidth = borderWidth / 2;
            outsideWidth = borderWidth / 2;
          } else {
            outsideWidth = borderWidth;
          }

          outsideWidth += borderGap;
          insideWidth -= borderGap;

          if (insideWidth < 0) {
            outsideWidth += insideWidth;
            insideWidth = 0;
          }
          if (outsideWidth < 0) {
            insideWidth += outsideWidth;
            outsideWidth = 0;
          }

          const shadows: string[] = [];
          if (outsideWidth > 0) {
            shadows.push(`0 0 0 ${outsideWidth}px ${rgbaColor}`);
          }
          if (insideWidth > 0) {
            shadows.push(`inset 0 0 0 ${insideWidth}px ${rgbaColor}`);
          }

          if (shadows.length > 0) {
            borderStyle += `box-shadow: ${shadows.join(", ")};`;
          }
        } else if (borderWidthIsArray) {
          // Individual borders per side [top, right, bottom, left]
          // Allow individual properties to override array values
          const topWidth =
            shaderProps["border-top"] ?? (borderWidth as number[])[0];
          const rightWidth =
            shaderProps["border-right"] ?? (borderWidth as number[])[1];
          const bottomWidth =
            shaderProps["border-bottom"] ?? (borderWidth as number[])[2];
          const leftWidth =
            shaderProps["border-left"] ?? (borderWidth as number[])[3];

          const widths = [topWidth, rightWidth, bottomWidth, leftWidth];
          const sides = ["top", "right", "bottom", "left"] as const;

          for (let i = 0; i < sides.length; i++) {
            const width = widths[i];
            if (typeof width === "number" && width !== 0) {
              borderStyle += `border-${sides[i]}: ${width}px solid ${rgbaColor};`;
            }
          }
        }
      }
      // Rounded
      if (typeof radius === "number" && radius > 0) {
        radiusStyle += `border-radius: ${radius}px;`;
      } else if (Array.isArray(radius) && radius.length === 4) {
        radiusStyle += `border-radius: ${radius[0]}px ${radius[1]}px ${radius[2]}px ${radius[3]}px;`;
      }

      if ("radial" in shaderProps) {
        const rg = shaderProps.radial as
          | Partial<lng.RadialGradientProps>
          | undefined;
        const colors = Array.isArray(rg?.colors) ? rg.colors : [];
        const stops = Array.isArray(rg?.stops) ? rg.stops : undefined;
        const pivot = Array.isArray(rg?.pivot) ? rg.pivot : [0.5, 0.5];
        const width = typeof rg?.w === "number" ? rg.w : props.w || 0;
        const height = typeof rg?.h === "number" ? rg.h : width;

        if (colors.length > 0) {
          const gradientStops = buildGradientStops(colors, stops);
          if (gradientStops) {
            if (colors.length === 1) {
              // Single color -> solid fill
              if (srcImg || gradient) {
                maskStyle += `mask-image: linear-gradient(${gradientStops});`;
              } else {
                bgStyle += `background-color: ${colorToRgba(colors[0]!)};`;
              }
            } else {
              const isEllipse = width > 0 && height > 0 && width !== height;
              const pivotX = (pivot[0] ?? 0.5) * 100;
              const pivotY = (pivot[1] ?? 0.5) * 100;
              let sizePart = "";
              if (width > 0 && height > 0) {
                if (!isEllipse && width === height) {
                  sizePart = `${Math.round(width)}px`;
                } else {
                  sizePart = `${Math.round(width)}px ${Math.round(height)}px`;
                }
              } else {
                sizePart = "closest-side";
              }
              const radialGradient = `radial-gradient(${isEllipse ? "ellipse" : "circle"} ${sizePart} at ${pivotX.toFixed(2)}% ${pivotY.toFixed(2)}%, ${gradientStops})`;
              if (srcImg || gradient) {
                maskStyle += `mask-image: ${radialGradient};`;
              } else {
                bgStyle += `background-image: ${radialGradient};`;
                bgStyle += `background-repeat: no-repeat;`;
                bgStyle += `background-size: 100% 100%;`;
              }
            }
          }
        }
      }

      if ("linear" in shaderProps) {
        const lg = shaderProps.linear as
          | Partial<lng.LinearGradientProps>
          | undefined;
        const colors = Array.isArray(lg?.colors) ? lg.colors : [];
        const stops = Array.isArray(lg?.stops) ? lg.stops : undefined;
        const angleRad = typeof lg?.angle === "number" ? lg.angle : 0; // radians

        if (colors.length > 0) {
          const gradientStops = buildGradientStops(colors, stops);
          if (gradientStops) {
            if (colors.length === 1) {
              if (srcImg || gradient) {
                maskStyle += `mask-image: linear-gradient(${gradientStops});`;
              } else {
                bgStyle += `background-color: ${colorToRgba(colors[0]!)};`;
              }
            } else {
              const angleDeg = 180 * (angleRad / Math.PI - 1);
              const linearGradient = `linear-gradient(${angleDeg.toFixed(2)}deg, ${gradientStops})`;
              if (srcImg || gradient) {
                maskStyle += `mask-image: ${linearGradient};`;
              } else {
                bgStyle += `background-image: ${linearGradient};`;
                bgStyle += `background-repeat: no-repeat;`;
                bgStyle += `background-size: 100% 100%;`;
              }
            }
          }
        }
      }
    }

    if (maskStyle !== "") {
      if (!supportsStandardMask && supportsWebkitMask) {
        maskStyle = maskStyle.replace(/mask-/g, "-webkit-mask-");
      } else if (!supportsCssMask) {
        maskStyle = "";
      }
      if (maskStyle !== "") {
        needsBackgroundLayer = true;
      }
    }

    // If there's still no reason to use divBg, check out tint/gradient/subtexture/radius/bgStyle
    if (!needsBackgroundLayer && rawImgSrc) {
      needsBackgroundLayer =
        hasTint ||
        !!gradient ||
        srcPos !== null ||
        radiusStyle !== "" ||
        bgStyle !== "";
    }

    style += radiusStyle;

    if (needsBackgroundLayer) {
      if (node.divBg == null) {
        node.divBg = document.createElement("div");
        node.div.insertBefore(node.divBg, node.div.firstChild);
      } else if (node.divBg.parentElement !== node.div) {
        node.div.insertBefore(node.divBg, node.div.firstChild);
      }

      const isSyncSubtextureUpdate =
        rawImgSrc != null &&
        srcPos != null &&
        !!node.imgEl &&
        node.imgEl.complete &&
        node.imgEl.dataset.rawSrc === rawImgSrc;
      if (isSyncSubtextureUpdate) {
        node.imageLoading = true;
      }

      let bgLayerStyle =
        "position: absolute; top:0; left:0; right:0; bottom:0; z-index: -1; pointer-events: none;";
      // overflow:hidden clips the transformed imgEl to prevent sprite bleed-through
      // for non-tinted subtextures, and to enforce borderRadius clipping on the
      // <img> itself: older WebKit engines (e.g. PS4) don't clip a replaced
      // element's (img) own content via border-radius, only its background/border,
      // so relying on radiusStyle alone leaves the image square on that platform.
      // NOT applied when hasDivBgTint because overflow:hidden + CSS mask-image
      // causes a 1px white border artifact on WebKit.
      // Tinted nodes use mask-image for visual clipping, so overflow:hidden is unnecessary.
      if ((srcPos !== null || radiusStyle !== "") && !hasDivBgTint) {
        bgLayerStyle += "overflow: hidden;";
      }
      if (bgStyle) {
        bgLayerStyle += bgStyle;
      }
      if (maskStyle) {
        bgLayerStyle += maskStyle;
      }
      if (hasDivBgTint && srcPos != null && node.imageLoading) {
        bgLayerStyle += "opacity: 0;";
      }

      node.divBg.setAttribute("style", bgLayerStyle + radiusStyle);

      if (rawImgSrc) {
        if (!node.imgEl) {
          const img = document.createElement("img");
          node.imgEl = img;
          img.alt = "";
          img.setAttribute("aria-hidden", "true");
          img.setAttribute("loading", "lazy");

          img.addEventListener("load", () => {
            if (node.destroyed || node.imgEl !== img) return;
            const payload: lng.NodeTextureLoadedPayload = {
              type: "texture",
              dimensions: {
                w: img.naturalWidth,
                h: img.naturalHeight,
              },
            };
            img.style.display = "";
            applySubTextureScaling(node, img, node.lazyImageSubTextureProps);

            if (!node.lazyImageSubTextureProps) {
              applyLegacyObjectFit(node, img, null);
            }

            // Reveal only after final fit/positioning is applied
            node.imageLoading = false;
            img.style.opacity = "1";
            node.showBackgroundLayer();
            node.emit("loaded", payload);
          });

          img.addEventListener("error", () => {
            if (node.destroyed || node.imgEl !== img) return;
            node.imageLoading = false;
            node.showBackgroundLayer();
            img.removeAttribute("src");
            img.style.display = "none";
            img.removeAttribute("data-rawSrc");

            const failedSrc =
              img.dataset.pendingSrc || node.lazyImagePendingSrc || "";

            const payload: lng.NodeTextureFailedPayload = {
              type: "texture",
              error: new Error(`Failed to load image: ${failedSrc}`),
            };
            node.emit("failed", payload);
          });
        }

        node.lazyImagePendingSrc = rawImgSrc;
        node.lazyImageSubTextureProps = srcPos;
        node.imgEl.dataset.pendingSrc = rawImgSrc;

        if (node.imgEl.parentElement !== node.divBg) {
          node.divBg.appendChild(node.imgEl);
        }

        node.imgEl.setAttribute("style", imgStyle + radiusStyle);

        if (hasDivBgTint) {
          node.imgEl.style.visibility = "hidden";
        }

        if (isRenderStateInBounds(node.renderState)) {
          node.applyPendingImageSrc();
        } else if (!node.imgEl.dataset.rawSrc) {
          node.imgEl.removeAttribute("src");
        }

        if (
          srcPos &&
          node.imgEl.complete &&
          node.imgEl.dataset.rawSrc === rawImgSrc
        ) {
          applySubTextureScaling(node, node.imgEl, srcPos);
          if (node.imageLoading) {
            node.imageLoading = false;
            node.imgEl.style.opacity = "1";
            node.showBackgroundLayer();
          }
        }
        if (
          !srcPos &&
          node.imgEl.complete &&
          (!supportsObjectFit || !supportsObjectPosition) &&
          node.imgEl.dataset.rawSrc === rawImgSrc
        ) {
          applyLegacyObjectFit(node, node.imgEl, srcPos);
        }
      } else {
        removeNodeImage(node);
      }
    } else if (rawImgSrc) {
      // Image directly in node.div (without divBg) when there is no tint/gradient

      // Cleanup divBg
      if (node.divBg) {
        node.divBg.remove();
        node.divBg = undefined;
      }

      const isSyncSubtextureUpdate =
        srcPos != null &&
        !!node.imgEl &&
        node.imgEl.complete &&
        node.imgEl.dataset.rawSrc === rawImgSrc;
      if (isSyncSubtextureUpdate) {
        node.imageLoading = true;
      }

      if (!node.imgEl) {
        const img = document.createElement("img");
        node.imgEl = img;
        img.alt = "";
        img.setAttribute("aria-hidden", "true");
        img.setAttribute("loading", "lazy");

        img.addEventListener("load", () => {
          if (node.destroyed || node.imgEl !== img) return;
          const payload: lng.NodeTextureLoadedPayload = {
            type: "texture",
            dimensions: {
              w: img.naturalWidth,
              h: img.naturalHeight,
            },
          };
          img.style.display = "";
          applySubTextureScaling(node, img, node.lazyImageSubTextureProps);

          if (!node.lazyImageSubTextureProps) {
            applyLegacyObjectFit(node, img, null);
          }

          node.imageLoading = false;
          img.style.opacity = "1";
          node.emit("loaded", payload);
        });

        img.addEventListener("error", () => {
          if (node.destroyed || node.imgEl !== img) return;
          node.imageLoading = false;
          img.removeAttribute("src");
          img.style.display = "none";
          img.removeAttribute("data-rawSrc");

          const failedSrc =
            img.dataset.pendingSrc || node.lazyImagePendingSrc || "";

          const payload: lng.NodeTextureFailedPayload = {
            type: "texture",
            error: new Error(`Failed to load image: ${failedSrc}`),
          };
          node.emit("failed", payload);
        });
      }

      node.lazyImagePendingSrc = rawImgSrc;
      node.lazyImageSubTextureProps = srcPos;
      node.imgEl.dataset.pendingSrc = rawImgSrc;

      if (node.imgEl.parentElement !== node.div) {
        node.div.appendChild(node.imgEl);
      }

      node.imgEl.setAttribute("style", imgStyle + radiusStyle);

      if (isRenderStateInBounds(node.renderState)) {
        node.applyPendingImageSrc();
      } else if (!node.imgEl.dataset.rawSrc) {
        node.imgEl.removeAttribute("src");
      }

      if (
        srcPos &&
        node.imgEl.complete &&
        node.imgEl.dataset.rawSrc === rawImgSrc
      ) {
        applySubTextureScaling(node, node.imgEl, srcPos);
        if (node.imageLoading) {
          node.imageLoading = false;
          node.imgEl.style.opacity = "1";
        }
      }
      if (
        !srcPos &&
        node.imgEl.complete &&
        (!supportsObjectFit || !supportsObjectPosition) &&
        node.imgEl.dataset.rawSrc === rawImgSrc
      ) {
        applyLegacyObjectFit(node, node.imgEl, srcPos);
      }
    } else {
      removeNodeImage(node);
      if (node.divBg) {
        node.divBg.remove();
        node.divBg = undefined;
      }
      style += bgStyle;
    }

    updateNodeVector(node, radiusStyle);

    const needsSeparateBorderLayer = needsBackgroundLayer && maskStyle !== "";

    if (needsSeparateBorderLayer) {
      if (node.divBorder == null) {
        node.divBorder = document.createElement("div");
        node.div.appendChild(node.divBorder);
      }
    } else if (node.divBorder) {
      node.divBorder.remove();
      node.divBorder = undefined;
    }

    if (node.divBorder == null) {
      style += borderStyle;
    } else {
      let borderLayerStyle =
        "position: absolute; top:0; left:0; right:0; bottom:0; z-index: -1; pointer-events: none;";
      borderLayerStyle += borderStyle;
      node.divBorder.setAttribute("style", borderLayerStyle + radiusStyle);
    }
  }

  const newStyle = compactString(style);
  if (node._lastStyleStr !== newStyle) {
    node._lastStyleStr = newStyle;
    node.div.setAttribute("style", newStyle);
  }

  updateRenderStateIfNeeded(node);
}

const textNodesToMeasure = new Set<DOMText>();
const containTextNodes = new Set<DOMText>();
let fontLoadingTarget: FontFaceSet | undefined;
let textMeasurementTimer: ReturnType<typeof setTimeout> | undefined;
let textMeasurementGeneration = 0;

type Size = { width: number; height: number };

function getElSize(node: DOMNode): Size {
  const rawRect = node.div.getBoundingClientRect();
  const dpr = Config.rendererOptions?.deviceLogicalPixelRatio ?? 1;
  let width = rawRect.width / dpr;
  let height = rawRect.height / dpr;

  for (;;) {
    width /= node.props.scaleX;
    height /= node.props.scaleY;

    if (node.parent instanceof DOMNode) {
      node = node.parent;
    } else {
      break;
    }
  }

  return { width, height };
}

/*
  Text nodes with contain 'width' or 'none'
  need to have their height or width calculated.
  And then cause the flex layout to be recalculated.
*/
function resizeDOMText(node: DOMText, size: Size | undefined): boolean {
  if (!size) return false;
  let dimensionsChanged = false;
  if (node.contain === "width") {
    if (node.props.w !== size.width) {
      node.w = size.width;
      dimensionsChanged = true;
    }
    if (node.props.h !== size.height) {
      node.h = size.height;
      dimensionsChanged = true;
    }
  } else if (node.props.h !== size.height || node.props.w !== size.width) {
    node.w = size.width;
    node.h = size.height;
    dimensionsChanged = true;
  }
  return dimensionsChanged;
}

const measuresContent = (node: DOMText) => node.contain === "width" || node.contain === "none";

/**
 * Measures a batch of text in phases, reading every size before writing
 * any: a read after a write forces the browser to lay out again, once per
 * node when interleaved.
 */
function updateDOMTextSizes(nodes: DOMText[]): void {
  const sizes = nodes.map((node) => (measuresContent(node) ? getElSize(node) : undefined));
  const changed = nodes.map((node, i) => resizeDOMText(node, sizes[i]));
  const truncated = nodes.map(({ div }) => div.scrollWidth > div.clientWidth || div.scrollHeight > div.clientHeight);
  nodes.forEach((node, i) => {
    if (node.loaded && !changed[i]) return;
    const payload: lng.NodeTextLoadedPayload = {
      type: "text",
      dimensions: { w: node.w, h: node.h },
      truncated: truncated[i]!,
    };
    node.emit("loaded", payload);
    node.loaded = true;
  });
}

function invalidateTextMeasurement() {
  if (textMeasurementTimer !== undefined) clearTimeout(textMeasurementTimer);
  textMeasurementTimer = undefined;
  // FontFaceSet.ready cannot be cancelled; its continuation must not measure a later scene.
  textMeasurementGeneration++;
}

function updateDOMTextMeasurements() {
  invalidateTextMeasurement();
  const nodes = Array.from(textNodesToMeasure);
  textNodesToMeasure.clear();
  updateDOMTextSizes(nodes);
}

function requestTextMeasurement(delay?: number) {
  if (textMeasurementTimer !== undefined) clearTimeout(textMeasurementTimer);
  textMeasurementTimer = undefined;
  if (delay !== undefined) {
    textMeasurementTimer = setTimeout(updateDOMTextMeasurements, delay);
    return;
  }
  // After the rest of this change has created its text, and before it paints.
  const generation = textMeasurementGeneration;
  queueMicrotask(() => {
    if (generation === textMeasurementGeneration) updateDOMTextMeasurements();
  });
}

function releaseIdleTextResources() {
  if (!textNodesToMeasure.size) invalidateTextMeasurement();
  if (!containTextNodes.size && fontLoadingTarget) {
    fontLoadingTarget.removeEventListener(
      "loadingdone",
      scheduleContainTextNodesMeasurement,
    );
    fontLoadingTarget = undefined;
  }
}

function stopTextMeasurementsForStage(stage: IRendererStage) {
  textNodesToMeasure.forEach((node) => {
    if (node.stage === stage) textNodesToMeasure.delete(node);
  });
  containTextNodes.forEach((node) => {
    if (node.stage === stage) containTextNodes.delete(node);
  });
  releaseIdleTextResources();
}

function shouldTrackContainTextNode(node: DOMText): boolean {
  return node.contain === "width" || node.contain === "none";
}

function isLiveTextNode(node: DOMText): boolean {
  return !node.destroyed && !(node.stage.root as DOMNode | null)?.destroyed;
}

function syncContainTextNodeTracking(node: DOMText): void {
  if (isLiveTextNode(node) && shouldTrackContainTextNode(node)) {
    containTextNodes.add(node);
  } else if (containTextNodes.delete(node)) {
    releaseIdleTextResources();
  }
}

function scheduleContainTextNodesMeasurement(): void {
  if (containTextNodes.size === 0) return;

  containTextNodes.forEach((node) => {
    if (node.div.isConnected) {
      textNodesToMeasure.add(node);
    }
  });

  if (textNodesToMeasure.size > 0) requestTextMeasurement();
}

function setupFontLoadingListeners(): void {
  if (fontLoadingTarget || typeof document === "undefined") return;
  const fonts = document.fonts;
  if (
    typeof fonts?.addEventListener === "function" &&
    typeof fonts.removeEventListener === "function"
  ) {
    fonts.addEventListener("loadingdone", scheduleContainTextNodesMeasurement);
    fontLoadingTarget = fonts;
  }
}

function scheduleUpdateDOMTextMeasurement(node: DOMText) {
  /*
    Make sure the font is loaded before measuring
  */

  if (!isLiveTextNode(node)) return;
  if (containTextNodes.has(node)) setupFontLoadingListeners();
  if (textNodesToMeasure.size === 0) {
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (fonts?.status === "loaded") {
      requestTextMeasurement();
    } else if (typeof fonts?.ready?.then === "function") {
      const generation = textMeasurementGeneration;
      void fonts.ready.then(() => {
        if (generation === textMeasurementGeneration) updateDOMTextMeasurements();
      });
    } else {
      // Fallback for devices without FontFaceSet.ready()
      requestTextMeasurement(500);
    }
  }

  textNodesToMeasure.add(node);
}

function updateNodeData(node: DOMNode | DOMText) {
  const data = node.data;
  for (const key in data) {
    const keyValue: unknown = data[key];
    if (keyValue === undefined) {
      node.div.removeAttribute("data-" + key);
    } else {
      // dataset[key] requires key to already be camelCase (DOMStringMap rejects hyphenated
      // property names outright, e.g. "section-id" -- SyntaxError: not a valid property
      // name). Our data props are passed as data-attribute-style keys (kebab-case), so use
      // setAttribute directly instead, consistent with the removeAttribute branch above.
      node.div.setAttribute("data-" + key, String(keyValue));
    }
  }
}

function resolveNodeDefaults(
  props: Partial<IRendererNodeProps>,
): IRendererNodeProps {
  const color = props.color ?? (props.vector != null ? 0xffffffff : 0x00000000);

  return {
    x: props.x ?? 0,
    y: props.y ?? 0,
    w: props.w ?? 0,
    h: props.h ?? 0,
    alpha: props.alpha ?? 1,
    ignoreParentAlpha: props.ignoreParentAlpha ?? false,
    displayNone: props.displayNone ?? false,
    opaque: props.opaque ?? false,
    autosize: props.autosize ?? false,
    clipping: props.clipping ?? false,
    color,
    colorTop: props.colorTop ?? color,
    colorBottom: props.colorBottom ?? color,
    colorLeft: props.colorLeft ?? color,
    colorRight: props.colorRight ?? color,
    colorBl: props.colorBl ?? props.colorBottom ?? props.colorLeft ?? color,
    colorBr: props.colorBr ?? props.colorBottom ?? props.colorRight ?? color,
    colorTl: props.colorTl ?? props.colorTop ?? props.colorLeft ?? color,
    colorTr: props.colorTr ?? props.colorTop ?? props.colorRight ?? color,
    zIndex: props.zIndex ?? 0,
    parent: props.parent ?? null,
    texture: props.texture ?? null,
    vector: props.vector ?? null,
    textureOptions: props.textureOptions ?? {},
    shader: props.shader ?? defaultShader,
    // Since setting the `src` will trigger a texture load, we need to set it after
    // we set the texture. Otherwise, problems happen.
    src: props.src ?? null,
    srcHeight: props.srcHeight,
    srcWidth: props.srcWidth,
    srcX: props.srcX,
    srcY: props.srcY,
    scale: props.scale ?? null,
    scaleX: props.scaleX ?? props.scale ?? 1,
    scaleY: props.scaleY ?? props.scale ?? 1,
    mount: props.mount ?? 0,
    mountX: props.mountX ?? props.mount ?? 0,
    mountY: props.mountY ?? props.mount ?? 0,
    pivot: props.pivot ?? 0.5,
    pivotX: props.pivotX ?? props.pivot ?? 0.5,
    pivotY: props.pivotY ?? props.pivot ?? 0.5,
    rotation: props.rotation ?? 0,
    placeholderColor: props.placeholderColor ?? 0,
    data: props.data ?? {},
    imageType: props.imageType,
    rtl: props.rtl ?? null,
    atlasGroup: props.atlasGroup,
  };
}

function resolveTextNodeDefaults(
  props: Partial<IRendererTextNodeProps>,
): IRendererTextNodeProps {
  return {
    ...resolveNodeDefaults(props),
    text: props.text ?? "",
    fontSize: props.fontSize ?? 16,
    fontFamily: props.fontFamily ?? "sans-serif",
    fontStyle: props.fontStyle ?? "normal",
    fontWeight: props.fontWeight ?? "normal",
    forceLoad: props.forceLoad ?? false,
    textAlign: props.textAlign ?? "left",
    contain: props.contain ?? "none",
    offsetY: props.offsetY ?? 0,
    letterSpacing: props.letterSpacing ?? 0,
    lineHeight: props.lineHeight ?? 0,
    maxLines: props.maxLines ?? 0,
    maxWidth: props.maxWidth ?? 0,
    maxHeight: props.maxHeight ?? 0,
    verticalAlign: props.verticalAlign ?? "middle",
    overflowSuffix: props.overflowSuffix ?? "...",
    wordBreak: props.wordBreak ?? "overflow",
  };
}

const defaultShader: IRendererShader = {
  shaderType: "",
  props: undefined,
};

let lastNodeId = 0;

/** Render-state labels, used for the `data-state` debug attribute only. */
const CoreNodeRenderStateMap = new Map<number, string>([
  [0, "init"],
  [2, "outOfBounds"],
  [4, "inBounds"],
  [8, "inViewport"],
]);

export class DOMNode extends EventEmitter implements IRendererNode {
  div = document.createElement("div");
  divBg: HTMLElement | undefined;
  divBorder: HTMLElement | undefined;
  imgEl: HTMLImageElement | undefined;
  vectorLayer: DOMVector | undefined;
  imageLoading = false;
  lazyImagePendingSrc: string | null = null;
  lazyImageSubTextureProps:
    | InstanceType<lng.TextureMap["SubTexture"]>["props"]
    | null = null;
  boundsDirty = true;
  children = new Set<DOMNode>();
  /** Cached result of the last updateNodeStyles call — avoids redundant setAttribute writes. */
  _lastStyleStr: string = "";

  id = ++lastNodeId;

  renderState: lng.CoreNodeRenderState = 0 /* Init */;

  preventCleanup = true;

  destroyed = false;

  constructor(
    public stage: IRendererStage,
    public props: IRendererNodeProps,
  ) {
    super();

    // @ts-expect-error
    this.div._node = this;
    this.div.setAttribute("data-id", String(this.id));
    elMap.set(this, this.div);

    const parent = this.props.parent;
    if (parent instanceof DOMNode) {
      parent.children.add(this);
    }

    updateNodeParent(this);
    updateNodeStyles(this);
    updateNodeData(this);
  }

  destroy(): void {
    this.markDestroyed();
    releaseIdleTextResources();
    elMap.delete(this);
    const parent = this.props.parent;
    if (parent instanceof DOMNode) {
      parent.children.delete(this);
    }
    this.div.parentNode?.removeChild(this.div);
  }

  // Like CoreNode, destroying a node marks its whole subtree destroyed.
  private markDestroyed() {
    this.destroyed = true;
    removeNodeImage(this);
    removeNodeVector(this);
    this.removeAllListeners();
    nodeAnimationTasks.get(this)?.forEach((task) => task.stop());
    if (this instanceof DOMText) {
      textNodesToMeasure.delete(this);
      containTextNodes.delete(this);
    }
    for (const child of this.children) {
      child.markDestroyed();
    }
  }

  get parent() {
    return this.props.parent;
  }
  set parent(value: IRendererNode | null) {
    if (this.props.parent === value) return;

    const prevParent = this.props.parent;
    if (prevParent instanceof DOMNode) {
      prevParent.children.delete(this);
      prevParent.markChildrenBoundsDirty();
    }

    this.props.parent = value;

    if (value instanceof DOMNode) {
      value.children.add(this);
      value.markChildrenBoundsDirty();
    }

    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateNodeParent(this);
  }

  public markChildrenBoundsDirty() {
    for (const child of this.children) {
      child.boundsDirty = true;

      if (child !== child.stage.root) {
        if (child.props.vector != null || nodeHasTextureSource(child)) {
          const nextState = computeRenderStateForNode(child);

          if (nextState != null) {
            child.updateRenderState(nextState);
          }
        }
        child.boundsDirty = false;
      }

      child.markChildrenBoundsDirty();
    }
  }

  animate = animate;
  animateProp = animateProp;

  updateRenderState(renderState: lng.CoreNodeRenderState) {
    if (renderState === this.renderState) return;
    const previous = this.renderState;
    this.renderState = renderState;
    if (isRenderStateInBounds(renderState)) {
      this.applyPendingImageSrc();
    }
    // Viewport entry/exit is the whole observable surface, matching CoreNode.
    // `inBounds` stays internal: it only exists so textures preload ahead of a
    // node scrolling on screen. Exit fires for InViewport -> InBounds and
    // InViewport -> OutOfBounds alike.
    if (renderState === 8 /* InViewport */) {
      this.emit("inViewport", { previous, current: renderState });
    } else if (previous === 8 /* InViewport */) {
      this.emit("outOfViewport", { previous, current: renderState });
    }
    if (this.imgEl) {
      this.imgEl.dataset.state = CoreNodeRenderStateMap.get(renderState);
    }
  }

  showBackgroundLayer() {
    if (this.divBg) {
      this.divBg.style.opacity = "1";
    }
  }

  hideMaskedBackgroundLayer() {
    if (
      this.divBg &&
      (this.divBg.style.maskImage || this.divBg.style.webkitMaskImage)
    ) {
      this.divBg.style.opacity = "0";
    }
  }

  applyPendingImageSrc() {
    if (!this.imgEl) return;
    const pendingSrc = this.lazyImagePendingSrc;
    if (!pendingSrc) return;
    if (this.imgEl.dataset.rawSrc === pendingSrc) return;
    // Hide transient frame while source is loading and being fitted.
    this.imageLoading = true;
    this.imgEl.style.opacity = "0";
    this.hideMaskedBackgroundLayer();
    this.imgEl.style.display = "";
    this.imgEl.dataset.pendingSrc = pendingSrc;
    // crossOrigin + data: URI fails to load on old WebKit engines (e.g. PS4 WebMAF) —
    // only request CORS for real network sources, never for inlined base64 images.
    if (pendingSrc.startsWith("data:")) {
      this.imgEl.removeAttribute("crossorigin");
    } else {
      this.imgEl.crossOrigin = "anonymous";
    }
    this.imgEl.src = pendingSrc;
    this.imgEl.dataset.rawSrc = pendingSrc;
    this.imgEl.dataset.pendingSrc = "";
  }

  get x() {
    return this.props.x;
  }
  set x(v) {
    if (this.props.x === v) return;
    this.props.x = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateTransformOnly(this);
  }
  get y() {
    return this.props.y;
  }
  set y(v) {
    if (this.props.y === v) return;
    this.props.y = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateTransformOnly(this);
  }
  get w() {
    return this.props.w;
  }
  set w(v) {
    if (this.props.w === v) return;
    this.props.w = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateNodeStyles(this);
  }
  get h() {
    return this.props.h;
  }
  set h(v) {
    if (this.props.h === v) return;
    this.props.h = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateNodeStyles(this);
  }
  get width() {
    return this.props.w;
  }
  set width(v) {
    if (this.props.w === v) return;
    this.props.w = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateNodeStyles(this);
  }
  get height() {
    return this.props.h;
  }
  set height(v) {
    if (this.props.h === v) return;
    this.props.h = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateNodeStyles(this);
  }
  get alpha() {
    return this.props.alpha;
  }
  set alpha(v) {
    this.props.alpha = v;
    updateNodeStyles(this);
  }
  get autosize() {
    return this.props.autosize;
  }
  set autosize(v) {
    this.props.autosize = v;
    updateNodeStyles(this);
  }
  get clipping() {
    return this.props.clipping;
  }
  set clipping(v) {
    this.props.clipping = v;
    updateNodeStyles(this);
  }
  get color() {
    return this.props.color;
  }
  // As in the WebGL Node, a solid color replaces any gradient.
  set color(v) {
    const props = this.props;
    props.color = props.colorTop = props.colorBottom = v;
    props.colorLeft = props.colorRight = v;
    props.colorTl = props.colorTr = props.colorBl = props.colorBr = v;
    updateNodeStyles(this);
  }
  get colorTop() {
    return this.props.colorTop;
  }
  set colorTop(v) {
    this.props.colorTop = v;
    updateNodeStyles(this);
  }
  get colorBottom() {
    return this.props.colorBottom;
  }
  set colorBottom(v) {
    this.props.colorBottom = v;
    updateNodeStyles(this);
  }
  get colorLeft() {
    return this.props.colorLeft;
  }
  set colorLeft(v) {
    this.props.colorLeft = v;
    updateNodeStyles(this);
  }
  get colorRight() {
    return this.props.colorRight;
  }
  set colorRight(v) {
    this.props.colorRight = v;
    updateNodeStyles(this);
  }
  get colorTl() {
    return this.props.colorTl;
  }
  set colorTl(v) {
    this.props.colorTl = v;
    updateNodeStyles(this);
  }
  get colorTr() {
    return this.props.colorTr;
  }
  set colorTr(v) {
    this.props.colorTr = v;
    updateNodeStyles(this);
  }
  get colorBr() {
    return this.props.colorBr;
  }
  set colorBr(v) {
    this.props.colorBr = v;
    updateNodeStyles(this);
  }
  get colorBl() {
    return this.props.colorBl;
  }
  set colorBl(v) {
    this.props.colorBl = v;
    updateNodeStyles(this);
  }
  get zIndex() {
    return this.props.zIndex;
  }
  set zIndex(v) {
    if (this.props.zIndex === v) return;
    this.props.zIndex = Math.ceil(v);
    updateNodeStyles(this);
  }
  get texture() {
    return this.props.texture;
  }
  set texture(v) {
    if (this.props.texture === v) return;
    this.props.texture = v;
    this.boundsDirty = true;
    updateNodeStyles(this);
  }
  get textureOptions(): IRendererNode["textureOptions"] {
    return this.props.textureOptions;
  }
  set textureOptions(v) {
    this.props.textureOptions = v;
    updateNodeStyles(this);
  }
  get src() {
    return this.props.src;
  }
  set src(v) {
    if (this.props.src === v) return;
    this.props.src = v;
    this.boundsDirty = true;
    updateNodeStyles(this);
  }
  get vector(): VectorData | null {
    return this.props.vector;
  }
  set vector(value: VectorData | null | undefined) {
    const next = value ?? null;
    if (this.props.vector === next) return;
    this.props.vector = next;
    this.boundsDirty = true;
    updateNodeStyles(this);
  }
  // Like the WebGL Node, the uniform props read and write their axes.
  get scale() {
    return this.props.scaleX;
  }
  set scale(v) {
    if (v == null) return;
    this.props.scale = v;
    if (this.props.scaleX === v && this.props.scaleY === v) return;
    this.props.scaleX = this.props.scaleY = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateTransformOnly(this);
  }
  get scaleX() {
    return this.props.scaleX;
  }
  set scaleX(v) {
    if (this.props.scaleX === v) return;
    this.props.scaleX = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateTransformOnly(this);
  }
  get scaleY() {
    return this.props.scaleY;
  }
  set scaleY(v) {
    if (this.props.scaleY === v) return;
    this.props.scaleY = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateTransformOnly(this);
  }
  get mount() {
    return this.props.mountX;
  }
  set mount(v) {
    this.props.mount = v;
    if (this.props.mountX === v && this.props.mountY === v) return;
    this.props.mountX = this.props.mountY = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateTransformOnly(this);
  }
  get mountX() {
    return this.props.mountX;
  }
  set mountX(v) {
    if (this.props.mountX === v) return;
    this.props.mountX = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateTransformOnly(this);
  }
  get mountY() {
    return this.props.mountY;
  }
  set mountY(v) {
    if (this.props.mountY === v) return;
    this.props.mountY = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateTransformOnly(this);
  }
  get pivot() {
    return this.props.pivotX;
  }
  set pivot(v) {
    this.props.pivot = v;
    if (this.props.pivotX === v && this.props.pivotY === v) return;
    this.props.pivotX = this.props.pivotY = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateNodeStyles(this);
  }
  get pivotX() {
    return this.props.pivotX;
  }
  set pivotX(v) {
    if (this.props.pivotX === v) return;
    this.props.pivotX = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateNodeStyles(this);
  }
  get pivotY() {
    return this.props.pivotY;
  }
  set pivotY(v) {
    if (this.props.pivotY === v) return;
    this.props.pivotY = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateNodeStyles(this);
  }
  get rotation() {
    return this.props.rotation;
  }
  set rotation(v) {
    if (this.props.rotation === v) return;
    this.props.rotation = v;
    this.boundsDirty = true;
    this.markChildrenBoundsDirty();
    updateTransformOnly(this);
  }
  get shader() {
    return this.props.shader;
  }
  set shader(v) {
    this.props.shader = v;
    updateNodeStyles(this);
  }

  get data(): IRendererNode["data"] {
    return this.props.data;
  }
  set data(v) {
    this.props.data = v;
    updateNodeData(this);
  }

  get imageType() {
    return this.props.imageType;
  }
  set imageType(v) {
    this.props.imageType = v;
  }
  get srcWidth() {
    return this.props.srcWidth;
  }
  set srcWidth(v) {
    this.props.srcWidth = v;
  }
  get srcHeight() {
    return this.props.srcHeight;
  }
  set srcHeight(v) {
    this.props.srcHeight = v;
  }
  get srcX() {
    return this.props.srcX;
  }
  set srcX(v) {
    this.props.srcX = v;
  }
  get srcY() {
    return this.props.srcY;
  }
  set srcY(v) {
    this.props.srcY = v;
  }
  get atlasGroup() {
    return this.props.atlasGroup;
  }
  set atlasGroup(v) {
    this.props.atlasGroup = v;
  }
  // Stored only: the DOM renderer does not mirror rtl layouts.
  get rtl() {
    return this.props.rtl;
  }
  set rtl(v) {
    this.props.rtl = v ?? null;
  }

  get ignoreParentAlpha(): boolean {
    return this.props.ignoreParentAlpha;
  }
  set ignoreParentAlpha(v: boolean) {
    this.props.ignoreParentAlpha = v;
    updateNodeStyles(this);
  }

  get opaque(): boolean {
    return this.props.opaque;
  }
  set opaque(v: boolean) {
    this.props.opaque = v;
  }

  get displayNone(): boolean {
    return this.props.displayNone;
  }
  set displayNone(v: boolean) {
    this.props.displayNone = v;
    updateNodeStyles(this);
  }

  get placeholderColor(): number {
    return this.props.placeholderColor;
  }
  set placeholderColor(v: number) {
    this.props.placeholderColor = v;
    updateNodeStyles(this);
  }

  get absX(): number {
    const parent = this.props.parent;
    return (
      this.x +
      -this.w * this.mountX +
      (parent instanceof DOMNode ? parent.absX : 0)
    );
  }
  get absY(): number {
    const parent = this.props.parent;
    return (
      this.y +
      -this.h * this.mountY +
      (parent instanceof DOMNode ? parent.absY : 0)
    );
  }
}

class DOMText extends DOMNode {
  public loaded = false;

  constructor(
    stage: IRendererStage,
    public override props: IRendererTextNodeProps,
  ) {
    super(stage, props);
    this.div.innerText = props.text;
    updateNodeStyles(this);
    syncContainTextNodeTracking(this);
    scheduleUpdateDOMTextMeasurement(this);
  }

  get text() {
    return this.props.text;
  }
  set text(v) {
    if (this.props.text === v) return;
    this.props.text = v;
    this.div.innerText = v;
    scheduleUpdateDOMTextMeasurement(this);
  }
  get fontFamily() {
    return this.props.fontFamily;
  }
  set fontFamily(v) {
    if (this.props.fontFamily === v) return;
    this.props.fontFamily = v;
    updateNodeStyles(this);
    scheduleUpdateDOMTextMeasurement(this);
  }
  get fontSize() {
    return this.props.fontSize;
  }
  set fontSize(v) {
    if (this.props.fontSize === v) return;
    this.props.fontSize = v;
    updateNodeStyles(this);
    scheduleUpdateDOMTextMeasurement(this);
  }
  get fontStyle() {
    return this.props.fontStyle;
  }
  set fontStyle(v) {
    if (this.props.fontStyle === v) return;
    this.props.fontStyle = v;
    updateNodeStyles(this);
    scheduleUpdateDOMTextMeasurement(this);
  }
  get fontWeight() {
    return this.props.fontWeight;
  }
  set fontWeight(v) {
    if (this.props.fontWeight === v) return;
    this.props.fontWeight = v;
    updateNodeStyles(this);
    scheduleUpdateDOMTextMeasurement(this);
  }
  get fontStretch() {
    return this.props.fontStretch;
  }
  set fontStretch(v) {
    if (this.props.fontStretch === v) return;
    this.props.fontStretch = v;
    updateNodeStyles(this);
    scheduleUpdateDOMTextMeasurement(this);
  }
  get forceLoad() {
    return this.props.forceLoad;
  }
  set forceLoad(v) {
    this.props.forceLoad = v;
  }
  get lineHeight() {
    return this.props.lineHeight;
  }
  set lineHeight(v) {
    if (this.props.lineHeight === v) return;
    this.props.lineHeight = v;
    updateNodeStyles(this);
    scheduleUpdateDOMTextMeasurement(this);
  }
  get maxWidth() {
    return this.props.maxWidth;
  }
  set maxWidth(v) {
    if (this.props.maxWidth === v) return;
    this.props.maxWidth = v;
    updateNodeStyles(this);
    scheduleUpdateDOMTextMeasurement(this);
  }
  get maxHeight() {
    return this.props.maxHeight;
  }
  set maxHeight(v) {
    if (this.props.maxHeight === v) return;
    this.props.maxHeight = v;
    updateNodeStyles(this);
    scheduleUpdateDOMTextMeasurement(this);
  }
  get letterSpacing() {
    return this.props.letterSpacing;
  }
  set letterSpacing(v) {
    if (this.props.letterSpacing === v) return;
    this.props.letterSpacing = v;
    updateNodeStyles(this);
    scheduleUpdateDOMTextMeasurement(this);
  }
  get textAlign() {
    return this.props.textAlign;
  }
  set textAlign(v) {
    if (this.props.textAlign === v) return;
    this.props.textAlign = v;
    updateNodeStyles(this);
  }
  get overflowSuffix() {
    return this.props.overflowSuffix;
  }
  set overflowSuffix(v) {
    if (this.props.overflowSuffix === v) return;
    this.props.overflowSuffix = v;
    updateNodeStyles(this);
  }
  get maxLines() {
    return this.props.maxLines;
  }
  set maxLines(v) {
    if (this.props.maxLines === v) return;
    this.props.maxLines = v;
    updateNodeStyles(this);
    scheduleUpdateDOMTextMeasurement(this);
  }
  get contain() {
    return this.props.contain;
  }
  set contain(v) {
    if (this.props.contain === v) return;
    this.props.contain = v;
    syncContainTextNodeTracking(this);
    updateNodeStyles(this);
    scheduleUpdateDOMTextMeasurement(this);
  }
  get verticalAlign() {
    return this.props.verticalAlign;
  }
  set verticalAlign(v) {
    this.props.verticalAlign = v;
    updateNodeStyles(this);
  }
  get offsetY() {
    return this.props.offsetY;
  }
  set offsetY(v) {
    this.props.offsetY = v;
    updateNodeStyles(this);
  }
  get wordBreak() {
    return this.props.wordBreak;
  }
  set wordBreak(v) {
    this.props.wordBreak = v;
    updateNodeStyles(this);
  }
}

function updateRootPosition(this: DOMRendererMain) {
  const { canvas, settings } = this;

  const rect = canvas.getBoundingClientRect();
  const { scrollTop, scrollLeft } = canvas.ownerDocument.documentElement;
  const top = scrollTop + rect.top;
  const left = scrollLeft + rect.left;

  const dpr = settings.deviceLogicalPixelRatio ?? 1;

  // Logical size: the root's scale below maps it to device pixels.
  const height = Math.ceil(settings.appHeight ?? 1080);
  const width = Math.ceil(settings.appWidth ?? 1920);

  this.root.div.style.left = `${left}px`;
  this.root.div.style.top = `${top}px`;
  this.root.div.style.width = `${width}px`;
  this.root.div.style.height = `${height}px`;
  this.root.div.style.position = "absolute";
  this.root.div.style.transformOrigin = "0 0 0";
  this.root.div.style.transform = `scale(${dpr}, ${dpr})`;
  this.root.div.style.overflow = "hidden";
}

export class DOMRendererMain implements IRendererMain {
  root: DOMNode;
  canvas: HTMLCanvasElement;
  stage: IRendererStage;
  private destroyed = false;
  private stopPositionUpdates?: () => void;
  private eventListeners: Map<
    string,
    Set<(target: unknown, data: unknown) => void>
  > = new Map();

  constructor(
    public settings: DomRendererMainSettings,
    rawTarget: string | HTMLElement,
  ) {
    if (typeof document === "undefined") {
      throw new Error("The DOM renderer requires a document");
    }

    let target: HTMLElement;
    if (typeof rawTarget === "string") {
      const result = document.getElementById(rawTarget);
      if (result instanceof HTMLElement) {
        target = result;
      } else {
        throw new Error(`Target #${rawTarget} not found`);
      }
    } else {
      target = rawTarget;
    }

    detectStyleSupport(document);
    const canvas = document.body.appendChild(document.createElement("canvas"));
    canvas.style.position = "absolute";
    canvas.style.top = "0";
    canvas.style.left = "0";
    canvas.style.width = "100vw";
    canvas.style.height = "100vh";

    this.canvas = canvas;

    this.stage = {
      root: null!,
      renderer: {
        mode: "canvas",
        boundsMargin: settings.boundsMargin,
      },
      animationManager: {
        registerAnimation(anim) {
          console.log("registerAnimation", anim);
        },
        unregisterAnimation(anim) {
          console.log("unregisterAnimation", anim);
        },
      },
      loadFont: async () => {},
      cleanup() {},
      requestRender() {},
    };

    this.root = new DOMNode(
      this.stage,
      resolveNodeDefaults({
        w: settings.appWidth ?? 1920,
        h: settings.appHeight ?? 1080,
        shader: defaultShader,
        zIndex: 1,
      }),
    );
    this.stage.root = this.root;
    target.appendChild(this.root.div);

    if (Config.fontSettings.fontFamily) {
      this.root.div.style.fontFamily = Config.fontSettings.fontFamily;
    }
    if (Config.fontSettings.fontSize) {
      this.root.div.style.fontSize = Config.fontSettings.fontSize + "px";
    }
    if (Config.fontSettings.lineHeight) {
      this.root.div.style.lineHeight = Config.fontSettings.lineHeight + "px";
    } else {
      this.root.div.style.lineHeight = "1.2";
    }
    if (Config.fontSettings.fontWeight) {
      this.root.div.style.fontWeight = String(Config.fontSettings.fontWeight);
    }

    updateRootPosition.call(this);

    const updatePosition = () => {
      if (!this.destroyed) updateRootPosition.call(this);
    };
    const mutationObserver = typeof MutationObserver !== "undefined"
      ? new MutationObserver(updatePosition)
      : undefined;
    const resizeObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(updatePosition)
      : undefined;
    const view = document.defaultView;
    mutationObserver?.observe(canvas, { attributes: true });
    resizeObserver?.observe(canvas);
    view?.addEventListener("resize", updatePosition);
    this.stopPositionUpdates = () => {
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      view?.removeEventListener("resize", updatePosition);
    };
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopPositionUpdates?.();
    this.stopPositionUpdates = undefined;
    this.removeAllListeners();
    stopAnimationsForStage(this.stage);
    stopTextMeasurementsForStage(this.stage);
    // The target and body only host our two elements; their styles and other children belong to the app.
    this.root.destroy();
    this.canvas.parentNode?.removeChild(this.canvas);
    clearFocusForStage(this.stage);
  }

  removeAllListeners(): void {
    if (this.eventListeners.size === 0) return;
    this.eventListeners.forEach((listeners) => listeners.clear());
    this.eventListeners.clear();
  }

  once<K extends string | number>(
    event: Extract<K, string>,
    listener: { [s: string]: (target: any, data: any) => void }[K],
  ): void {
    const wrappedListener = (target: any, data: any) => {
      this.off(event, wrappedListener);
      listener(target, data);
    };
    this.on(event, wrappedListener);
  }

  on(name: string, callback: (target: any, data: any) => void) {
    let listeners = this.eventListeners.get(name);
    if (!listeners) {
      listeners = new Set();
      this.eventListeners.set(name, listeners);
    }
    listeners.add(callback);
  }

  off<K extends string | number>(
    event: Extract<K, string>,
    listener: { [s: string]: (target: any, data: any) => void }[K],
  ): void {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      listeners.delete(listener);
      if (listeners.size === 0) {
        this.eventListeners.delete(event);
      }
    }
  }

  emit<K extends string | number>(
    event: Extract<K, string>,
    data: Parameters<any>[1],
  ): void;
  emit<K extends string | number>(
    event: Extract<K, string>,
    target: unknown,
    data: Parameters<any>[1],
  ): void;
  emit<K extends string | number>(
    event: Extract<K, string>,
    targetOrData: unknown,
    maybeData?: Parameters<any>[1],
  ): void {
    const listeners = this.eventListeners.get(event);
    if (!listeners || listeners.size === 0) {
      return;
    }

    const hasExplicitTarget = arguments.length === 3;
    const target = hasExplicitTarget ? targetOrData : this.root;
    const data = hasExplicitTarget ? maybeData : targetOrData;

    for (const listener of Array.from(listeners)) {
      try {
        listener(target, data);
      } catch (error) {
        console.error(`Error in listener for event "${event}"`, error);
      }
    }
  }

  createNode(props: Partial<IRendererNodeProps>): IRendererNode {
    return new DOMNode(this.stage, resolveNodeDefaults(props));
  }

  createTextNode(props: Partial<IRendererTextNodeProps>): IRendererTextNode {
    return new DOMText(this.stage, resolveTextNodeDefaults(props));
  }

  createShader(
    ...args: Parameters<typeof lng.RendererMain.prototype.createShader>
  ): ReturnType<typeof lng.RendererMain.prototype.createShader> {
    const [shaderType, props] = args;
    return {
      shaderType,
      props,
      program: {},
    } as unknown as ReturnType<typeof lng.RendererMain.prototype.createShader>;
  }

  createTexture<Type extends keyof lng.TextureMap>(
    textureType: Type,
    props: ExtractProps<lng.TextureMap[Type]>,
  ): InstanceType<lng.TextureMap[Type]> {
    let type = lng.TextureType.generic;
    switch (textureType) {
      case "SubTexture":
        type = lng.TextureType.subTexture;
        break;
      case "ImageTexture":
        type = lng.TextureType.image;
        break;
      case "ColorTexture":
        type = lng.TextureType.color;
        break;
      case "NoiseTexture":
        type = lng.TextureType.noise;
        break;
    }
    return { type, props } as InstanceType<lng.TextureMap[Type]>;
  }
}

export function loadFontToDom(font: FontLoadOptions): void {
  // fontFamily: string | string[];
  // metrics?: FontMetrics;
  // fontUrl?: string;
  // atlasUrl?: string;
  // atlasDataUrl?: string;

  if (
    typeof document === "undefined" ||
    !document.fonts ||
    typeof FontFace === "undefined" ||
    !font.fontUrl
  ) {
    return;
  }

  const fontSet = document.fonts as FontFaceSet & {
    add?: (font: FontFace) => FontFaceSet;
  };

  // One load may register the same file under several family names. Each name
  // needs its own FontFace — the browser dedupes the download by URL — so that
  // text referring to any of them resolves. Passing the array straight to
  // FontFace would stringify it into a single bogus family.
  const names = Array.isArray(font.fontFamily)
    ? font.fontFamily
    : [font.fontFamily];

  for (let i = 0; i < names.length; i++) {
    const fontFace = new FontFace(names[i]!, `url(${font.fontUrl})`);
    fontSet.add?.(fontFace);

    fontFace
      .load()
      .then(scheduleContainTextNodesMeasurement)
      .catch(() => {});
  }
}

export function isDomRenderer(
  r: lng.RendererMain | DOMRendererMain,
): r is DOMRendererMain {
  return r instanceof DOMRendererMain;
}
