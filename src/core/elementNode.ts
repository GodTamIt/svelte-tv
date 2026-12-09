// SPDX-License-Identifier: Apache-2.0
// Modified for Svelte TV.
// Ported from SolidTV; post-mutation work can also run before renderer startup.

import { renderer } from "./lightningInit.js";
import {
  type BorderRadius,
  type BorderStyle,
  type StyleEffects,
  type AnimationSettings,
  type ElementText,
  type Styles,
  type AnimationEvents,
  type AnimationEventHandler,
  type AddColorString,
  type TextProps,
  type OnEvent,
  type NewOmit,
  type SingleBorderStyle,
  type DollarString,
} from "./intrinsicTypes.js";
import States, { type NodeStates } from "./states.js";
import flex from "./flex.js";
import flexLayout from "./flexLayout.js";

const calculateFlex = (node: ElementNode) => (Config.fullFlexLayout ? flexLayout : flex)(node);
import {
  log,
  isArray,
  keyExists,
  isINode,
  isElementNode,
  isElementText,
  logRenderTree,
  isFunction,
} from "./utils.js";
import { isDev, SHADERS_ENABLED } from "./env.js";
import { Config, isDomRendererActive } from "./config.js";
import type {
  RendererMain,
  INode,
  AnimateProps,
  IAnimationController,
  LinearGradientProps,
  RadialGradientProps,
  ShadowProps,
  ITextNodeProps,
  INodeProps,
} from "../engine/index.js";
import { assertTruthy } from "../engine/utils.js";
import { NodeType, TextNode } from "./nodeTypes.js";
import {
  clearDestroyedFocus,
  hasPendingScopeChanges,
  isDestroyedFocusTarget,
  isFocusAllowed,
  isParkedFocusTarget,
  resolveScopeFocus,
  selectFocusPath,
  setActiveElementCore,
  type ForwardFocusHandler,
  type FocusNode,
} from "./focusManager.js";

import type {
  IRendererNode,
  IRendererNodeProps,
  IRendererShader,
  IRendererShaderProps,
  IRendererTextNode,
  IRendererTextNodeProps,
} from "./dom-renderer/domRendererTypes.js";

// Layout reads the tree after deletions, and focus reads the laid-out tree.
let postMutationQueued = false;
let postMutationPending = false;
let drainingPostMutation = false;
let ancestryChanged = false;
let lateLayoutStage: typeof renderer.stage | undefined;
let lateLayoutCallback: (() => void) | undefined;
let nextActiveElement: ElementNode | null = null;
const deferredAutofocus = new Set<ElementNode>();
const afterLayoutQueue: Array<() => void> = [];
const settledListeners = new Set<() => void>();
const suspendedAutofocus = new WeakMap<ElementNode, ElementNode | undefined>();
const layoutQueue = new Set<ElementNode>();
/** Above 0 while a layout runs: the sizes it writes don't queue another. */
let layoutDepth = 0;
const layoutBatch: Array<ElementNode | undefined> = [];
let layoutBatchLength = 0;
const elementDeleteQueue: ElementNode[] = [];
const parkedRoots = new Set<ElementNode>();

/** @internal */
export function hasParkedRoots(): boolean {
  return parkedRoots.size !== 0;
}

/** @internal */
export function disposeParkedRoots(backend: typeof renderer): void {
  if (backend !== renderer) return;
  // Svelte can skip a subtree's remove calls when it removes an enclosing node.
  // The backend's root walk cannot reach parked roots, and an explicit removal
  // may already be waiting on its onDestroy hook.
  try {
    for (const node of parkedRoots) node._destroy();
  } finally {
    parkedRoots.clear();
  }
}

export function enqueueDelete(node: ElementNode, n: number): void {
  if (node._queueDelete === undefined) {
    node._queueDelete = n;
    if (elementDeleteQueue.push(node) === 1) {
      schedulePostMutation();
    }
  } else {
    node._queueDelete += n;
  }
}

const defaultTransitionSettings: AnimationSettings = {};

/** Reports an error from a callback without abandoning the work around it. */
function rethrow(error: unknown) {
  setTimeout(() => { throw error; });
}

/** @internal */
export function schedulePostMutation() {
  if (drainingPostMutation) return;
  postMutationPending = true;
  if (postMutationQueued) return;
  postMutationQueued = true;
  queueMicrotask(flushPostMutationMicrotask);
}

function flushPostMutationMicrotask() {
  postMutationQueued = false;
  if (postMutationPending) runPostMutation();
}

function scheduleLateTextLayout(stage: typeof renderer.stage) {
  if (drainingPostMutation || lateLayoutStage === stage) return;
  if (!("reprocessUpdates" in stage) || !stage.reprocessUpdates) return;

  // WebGL delivers text measurements between scene walks. The ordinary
  // microtask is too late to include this layout in that frame.
  const flush = () => {
    if (
      lateLayoutCallback !== flush ||
      renderer?.stage !== stage ||
      (stage.root as INode).destroyed
    ) return;
    runPostMutation();
  };
  lateLayoutStage = stage;
  lateLayoutCallback = flush;
  stage.reprocessUpdates(flush);
}

function runPostMutation() {
  postMutationPending = false;
  lateLayoutStage = lateLayoutCallback = undefined;
  drainingPostMutation = true;
  try {
    drainPostMutation();
  } finally {
    drainingPostMutation = false;
    while (layoutBatchLength > 0) layoutBatch[--layoutBatchLength] = undefined;
  }
  // Focus handlers can enqueue work for a phase that has already finished.
  if (
    elementDeleteQueue.length ||
    layoutQueue.size ||
    afterLayoutQueue.length ||
    deferredAutofocus.size ||
    hasPendingScopeChanges() ||
    nextActiveElement !== null ||
    ancestryChanged
  ) {
    schedulePostMutation();
  }
}

function drainPostMutation() {
  // Phase 1: delete-flush
  if (elementDeleteQueue.length > 0) {
    try {
      for (const el of elementDeleteQueue) {
        const removed = (el._queueDelete ?? 0) < 0;
        el._queueDelete = undefined;
        if (!removed) continue;
        try {
          el.destroy();
        } catch (error) {
          // One failing onDestroy must not stall layout and focus for the session.
          rethrow(error);
        }
      }
    } finally {
      elementDeleteQueue.length = 0;
    }
  }

  // Phase 2: layout
  while (layoutQueue.size > 0) {
    for (const node of layoutQueue) layoutBatch[layoutBatchLength++] = node;
    layoutQueue.clear();
    while (layoutBatchLength > 0) {
      const node = layoutBatch[--layoutBatchLength]!;
      layoutBatch[layoutBatchLength] = undefined;
      if (!isDestroyedFocusTarget(node)) node.updateLayout();
    }
  }

  if (afterLayoutQueue.length) {
    const callbacks = afterLayoutQueue.splice(0);
    for (const callback of callbacks) callback();
  }

  // Resolve autofocus after the renderer has applied subtree visibility and layout.
  let autofocus: ElementNode | undefined;
  for (const node of deferredAutofocus) {
    if (!node.autofocus || isDestroyedFocusTarget(node)) continue;
    let scope: ElementNode | undefined = node;
    for (; scope; scope = scope.parent) {
      if (suspendedAutofocus.has(scope)) {
        suspendedAutofocus.set(scope, node);
        break;
      }
      if (scope._parkedAutofocus !== undefined) {
        scope._parkedAutofocus = node;
        break;
      }
    }
    if (!scope && isFocusAllowed(node)) autofocus = node;
  }
  deferredAutofocus.clear();
  autofocus?.setFocus();
  for (const listener of settledListeners) listener();

  const pending = takeRequestedFocus();
  const element = resolveScopeFocus(pending, requestScopeFocus);
  if (element) {
    if (element !== pending) selectFocusPath(element);
    setActiveElementCore(element);
  }
  ancestryChanged = false;
  // A scope opened by a focus callback still needs its autofocus pass.
  if (!hasPendingScopeChanges()) clearDestroyedFocus();
}

function takeRequestedFocus(): ElementNode | undefined {
  const pending = nextActiveElement ?? undefined;
  nextActiveElement = null;
  return pending;
}

function requestScopeFocus(node: ElementNode): ElementNode | undefined {
  node.setFocus();
  return takeRequestedFocus();
}

function queueAutofocus(node: ElementNode) {
  deferredAutofocus.add(node);
  schedulePostMutation();
}

/**
 * @internal Calls `listener` at the end of every pass that applied scene
 * changes, after autofocus has picked its target and before focus moves, so
 * a listener's setFocus wins. Returns a function that removes it.
 */
export function onSceneSettled(listener: () => void): () => void {
  settledListeners.add(listener);
  return () => { settledListeners.delete(listener); };
}

/** Runs `callback` once the pending deletions and layout have applied, before autofocus. */
export function afterLayout(callback: () => void): void {
  afterLayoutQueue.push(callback);
  schedulePostMutation();
}

function addToLayoutQueue(node: ElementNode) {
  layoutQueue.add(node);
  schedulePostMutation();
}

/**
 * Removes the first `item` from `arr` in place, as `splice(index, 1)` did,
 * without the array of removed items splice returns. Returns its index, or
 * -1 when it is not there.
 */
function removeItem<T>(arr: T[], item: T): number {
  const index = arr.indexOf(item);
  if (index > -1) {
    const last = arr.length - 1;
    for (let i = index; i < last; i++) {
      arr[i] = arr[i + 1]!;
    }
    arr.pop();
  }
  return index;
}

// Text-default template, built once on first use.  Config.fontSettings is
// expected to be set at app startup and not change afterwards.
let _fontTemplate: Array<[string, any]> | undefined;
let _fontFamilyIdx = -1;
let _fontFamilyWithWeight: string | undefined;

function buildFontTemplate() {
  const tpl: Array<[string, any]> = [];
  const fs = Config.fontSettings;
  if (fs) {
    for (const key in fs) {
      if (key === "fontFamily") {
        _fontFamilyIdx = tpl.length;
        _fontFamilyWithWeight = `${fs.fontFamily}${fs.fontWeight || ""}`;
      }
      tpl.push([key, fs[key]]);
    }
  }
  _fontTemplate = tpl;
}

const EFFECT_SHADER_KEYS = [
  "border",
  "borderTop",
  "borderRight",
  "borderBottom",
  "borderLeft",
  "shadow",
] as const satisfies ReadonlyArray<keyof StyleEffects>;

const hasOwnProperty = Object.prototype.hasOwnProperty;

// Handle individual border sides: transform width/w to bottom/left/right/top
const borderSideMap: Record<string, string> = {
  borderBottom: "bottom",
  borderLeft: "left",
  borderRight: "right",
  borderTop: "top",
};

// The shader prop each key of a style object writes, per style prefix
// (`border` + `width` → `border-w`, `borderTop` + `w` → `border-top`): built
// at a key's first write, so that a write builds no string.
const shaderPropNames: Record<string, Record<string, string> | undefined> =
  Object.create(null);

const parseAndAssignShaderProps = (
  prefix: string,
  obj: Record<string, unknown>,
  props: Record<string, unknown> = {},
) => {
  if (!obj) return;

  const side = borderSideMap[prefix];
  const actualPrefix = side ? "border" : prefix;
  let names = shaderPropNames[prefix];
  if (names === undefined) {
    names = Object.create(null) as Record<string, string>;
    shaderPropNames[prefix] = names;
  }

  props[actualPrefix] = obj;
  // The object's own enumerable keys in order, as Object.entries gave them,
  // without its arrays and closure.
  for (const key in obj) {
    if (!hasOwnProperty.call(obj, key)) continue;
    let name = names[key];
    if (name === undefined) {
      let transformedKey = key === "width" ? "w" : key;

      // If border side and key is width/w, transform to side (bottom/left/right/top)
      if (side && transformedKey === "w") {
        transformedKey = side;
      }

      name = actualPrefix + "-" + transformedKey;
      names[key] = name;
    }
    props[name] = obj[key];
  }
};

const assignEffects = (v: StyleEffects, props: Record<string, unknown>) => {
  if (v.rounded) props.radius = v.rounded.radius;
  if (v.borderRadius) props.radius = v.borderRadius;
  for (const k of EFFECT_SHADER_KEYS) {
    if (v[k]) parseAndAssignShaderProps(k, v[k], props);
  }
};

const assignShaderProp = (
  key: string,
  value: unknown,
  props: Record<string, unknown>,
) => {
  if (key === "rounded" || typeof value === "number") {
    props.radius = value;
  } else {
    parseAndAssignShaderProps(key, value as Record<string, unknown>, props);
  }
};

// The shader types convertToShader makes, by feature bits.
const BORDER_FEATURE = 1;
const SHADOW_FEATURE = 2;
const ROUNDED_SHADER_TYPES = [
  "rounded",
  "roundedWithBorder",
  "roundedWithShadow",
  "roundedWithBorderWithShadow",
];

const BORDER_WIDTH_KEYS = [
  "border-w",
  "border-top",
  "border-right",
  "border-bottom",
  "border-left",
];

// Whether a border width is above 0: read from `change` where it has the
// key, else from `props`. A border of width 0 needs no border shader.
const hasBorderWidth = (
  props: Record<string, unknown>,
  change?: Record<string, unknown>,
) => {
  for (const key of BORDER_WIDTH_KEYS) {
    const w = change !== undefined && key in change ? change[key] : props[key];
    if (isArray(w)) {
      for (let i = 0; i < w.length; i++) if (w[i] > 0) return true;
    } else if ((w as number) > 0) {
      return true;
    }
  }
  return false;
};

export function convertToShader(
  node: ElementNode,
  v: StyleEffects,
): IRendererShader {
  const props = v as Record<string, unknown>;
  const features =
    (hasBorderWidth(props) ? BORDER_FEATURE : 0) |
    (props.shadow ? SHADOW_FEATURE : 0);
  node._shaderProps = props;
  node._shaderFeatures = features;
  return renderer.createShader(
    ROUNDED_SHADER_TYPES[features]!,
    props,
  ) as IRendererShader;
}

function getPropertyAlias(name: string) {
  if (name === "w") return "width";
  if (name === "h") return "height";
  return name;
}

const LightningRendererNumberProps = [
  "alpha",
  "colorTop",
  "colorRight",
  "colorLeft",
  "colorBottom",
  "colorTl",
  "colorTr",
  "colorBl",
  "colorBr",
  "h",
  "fontSize",
  "lineHeight",
  "mount",
  "mountX",
  "mountY",
  "pivot",
  "pivotX",
  "pivotY",
  "rotation",
  "scale",
  "scaleX",
  "scaleY",
  "w",
  "worldX",
  "worldY",
  "x",
  "y",
  "zIndex",
  "zIndexLocked",
];

const LightningRendererNonAnimatingProps = [
  "absX",
  "absY",
  "atlasGroup",
  "autosize",
  "clipping",
  "contain",
  "componentName",
  "componentLocation",
  "data",
  "destroyed",
  "forceLoad",
  "fontStretch",
  "fontStyle",
  "group",
  "ignoreParentAlpha",
  "imageType",
  "opaque",
  "letterSpacing",
  "maxHeight",
  "maxLines",
  "maxWidth",
  "offsetY",
  "overflowSuffix",
  "placeholderColor",
  "preventCleanup",
  "scrollable",
  "scrollY",
  "srcHeight",
  "srcWidth",
  "srcX",
  "srcY",
  "strictBounds",
  "text",
  "textAlign",
  "textBaseline",
  "textOverflow",
  "texture",
  "textureOptions",
  "textRendererOverride",
  "verticalAlign",
  "wordBreak",
  "wordWrap",
];

declare global {
  interface HTMLElement {
    /** Assigned for development, to quickly get ElementNode from selected HTMLElement */
    element?: ElementNode;
  }
}

export type RendererNode = AddColorString<
  Partial<
    NewOmit<
      INode,
      "parent" | "shader" | "src" | "children" | "id" | "removeChild"
    >
  >
>;
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export interface ElementNode extends RendererNode, FocusNode {
  [key: string]: unknown;

  // Properties
  /** @internal for managing series of insertions and deletions */
  _queueDelete?: number;
  _animationQueue?:
    | Array<{
        props: Partial<AnimateProps>;
        animationSettings?: AnimationSettings;
      }>
    | undefined;
  _animationQueueSettings?: AnimationSettings;
  _animationRunning?: boolean;
  _animationGeneration?: number;
  _animationCurrent?: IAnimationController;
  /** The latest transition of each prop, for its stopped event. */
  _animationStopped?: Record<string, object>;
  /** The value each prop last transitioned to. */
  _animationTargets?: Record<string, number>;
  _animationSettings?: AnimationSettings;
  _autofocus?: any;
  _containsFlexGrow?: boolean | null;
  /** The main-axis size the author gave a flex item that flex grew or shrank. */
  _flexBaseSize?: number;
  /** The main-axis size flex last wrote to this item. */
  _flexSize?: number;
  /** @internal Null while parked without a pending autofocus target. */
  _parkedAutofocus?: ElementNode | null;
  _effects?: Record<string, any>;
  _rawShader?: { key: keyof StyleEffects; shader: IRendererShader };
  /** The props of a shader convertToShader made, kept to swap its type. */
  _shaderProps?: Record<string, unknown>;
  /** That shader's ROUNDED_SHADER_TYPES index: border 1, shadow 2. */
  _shaderFeatures?: number;
  _fontFamily?: string;
  _id: string | undefined;
  _parent: ElementNode | undefined;
  _rendererProps?: any;
  _states?: States;
  _style?: Styles;
  _theme?: Styles;
  _lastAnyKeyPressTime?: number;
  _type: "element" | "textNode";
  _undoStyles?: string[];
  _stateBase?: Record<string, unknown>;
  _display?: "flex" | "block" | "none";
  /** @internal The renderer's parent for it: an element, or a fragment it waits in. */
  _sceneParent: object | undefined;
  /** @internal Its children as Svelte placed them, comments and all. */
  _sceneChildren: unknown[] | undefined;
  /** @internal Attributes as Svelte set them, for getAttribute. */
  _sceneAttributes: Map<string, unknown> | undefined;
  /** @internal The props a plain-object `_sceneProps` last forwarded. */
  _sceneForwarded: Record<string, unknown> | undefined;
  /** @internal Event listeners Svelte added, by handler prop. */
  _sceneListeners: Map<string, { property: unknown; handlers: Set<(this: ElementNode, ...args: unknown[]) => unknown> }> | undefined;
  _flexItem?: boolean;
  _onLayout?: (this: ElementNode, target: ElementNode) => void;
  _requiresLayout: boolean;
  /** @internal the focus manager's generation stamp for the focus-path diff */
  _focusGen: number;
  autosize?: boolean;
  /**
   * Optional component name for inspector / dev tooling — emitted by the
   * Babel devtools plugin (see `devtools/jsx-locator.js`).
   */
  componentName?: string;
  /**
   * Optional source-location string for inspector / dev tooling — emitted by
   * the Babel devtools plugin.
   */
  componentLocation?: string;
  /**
   * The distance from the bottom edge of the parent element.
   * When `bottom` is set, `mountY` is automatically set to 1.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout
   */
  bottom?: number;
  /**
   * An array of child `ElementNode` or `ElementText` nodes.
   */
  children: Array<ElementNode | ElementText>;
  /**
   * Enable debug logging for this specific node.
   */
  debug?: boolean;
  /**
   * Specifies how much a flex item should grow relative to the rest of the flex items.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=flex-grow
   */
  flexGrow?: number;
  /**
   * Specifies whether flex items are forced onto one line or can wrap onto multiple lines.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=flex
   */
  flexWrap?: "nowrap" | "wrap" | "wrap-reverse";
  /**
   * Specifies the order of a flex item relative to the rest of the flex items.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=flex
   */
  flexOrder?: number;
  /**
   * Defines the ability for a flex item to shrink if necessary.
   * Defaults to 0 since existing legacy implementations did not shrink layout boxes.
   * Only available in NEW flex layout.
   */
  flexShrink?: number;
  /**
   * Defines the default size of an element before the remaining space is distributed.
   * Only available in NEW flex layout.
   */
  flexBasis?: number | string;
  /**
   * Forwards focus to a child element. It can be a numeric index of the child or a handler function.
   *
   * @see https://solid-tv.github.io/solid/#/essentials/focus?id=forwardfocus
   */
  forwardFocus?: number | ForwardFocusHandler;
  /**
   * If `true`, the states of this node will be propagated to its children.
   *
   * @see https://solid-tv.github.io/solid/#/essentials/states?id=forwardstates
   */
  forwardStates?: boolean;
  lng:
    | INode
    | IRendererNode
    | Partial<ElementNode>
    | (IRendererTextNode & { shader?: any });
  _ref?: ElementNode | ((node: ElementNode) => void);
  /**
   * A boolean indicating whether the node has been rendered.
   */
  rendered: boolean;
  /**
   * The main renderer instance.
   */
  renderer?: RendererMain;
  /**
   * The distance from the right edge of the parent element.
   * When `right` is set, `mountX` is automatically set to 1.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=layout-and-positioning-elements
   */
  right?: number;
  /**
   * The index of the currently selected child element, used for focus management for Column and Row components.
   */
  selected?: number;
  /**
   * The width of the element before flexbox layout is applied. Used internally for layout calculations.
   */
  preFlexwidth?: number;
  /**
   * The height of the element before flexbox layout is applied. Used internally for layout calculations.
   */
  preFlexheight?: number;
  /**
   * The text content of a text node.
   */
  text?: string;
  /**
   * Aligns flex items along the cross axis of the current line of the flex container.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=flex-properties
   */
  alignItems?: "flexStart" | "flexEnd" | "center";
  /**
   * Aligns a flex item along the cross axis, overriding the `alignItems` value of the flex container.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=flex-properties
   */
  alignSelf?: "flexStart" | "flexEnd" | "center";
  /**
   * The border style for all sides of the element. Takes an object with width and color properties.
   *
   * @see https://solid-tv.github.io/solid/#/essentials/effects?id=border-and-borderradius
   */
  border?: BorderStyle;
  /**
   * The border style for the bottom side of the element.
   *
   * @see https://solid-tv.github.io/solid/#/essentials/effects?id=border-and-borderradius
   */
  borderBottom?: SingleBorderStyle;
  /**
   * The border style for the left side of the element.
   *
   * @see https://solid-tv.github.io/solid/#/essentials/effects?id=border-and-borderradius
   */
  borderLeft?: SingleBorderStyle;
  /**
   * The radius of the element's corners.
   *
   * @see https://solid-tv.github.io/solid/#/essentials/effects?id=border-and-borderradius
   */
  borderRadius?: BorderRadius;
  /**
   * The border style for the right side of the element.
   *
   * @see https://solid-tv.github.io/solid/#/essentials/effects?id=border-and-borderradius
   */
  borderRight?: SingleBorderStyle;
  /**
   * The border style for the top side of the element.
   *
   * @see https://solid-tv.github.io/solid/#/essentials/effects?id=border-and-borderradius
   */
  borderTop?: SingleBorderStyle;
  /**
   * A shorthand to set both `centerX` and `centerY` to true.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=layout-and-positioning-elements
   */
  center?: boolean;
  /**
   * If `true`, centers the element horizontally within its parent.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=layout-and-positioning-elements
   */
  centerX?: boolean;
  /**
   * If `true`, centers the element vertically within its parent.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=layout-and-positioning-elements
   */
  centerY?: boolean;
  /**
   * Specifies the direction of the flex items.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=flex
   */
  direction?: "ltr" | "rtl";
  /**
   * Defines how the flex container's size is determined. 'contain' allows it to grow with its content, 'fixed' keeps it at its specified size.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=flex
   */
  flexBoundary?: "contain" | "fixed";
  /**
   * Defines how the flex container's cross-axis size is determined. 'fixed' keeps it at its specified size. Default is 'contain'.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=flex
   */
  flexCrossBoundary?: "fixed"; // default is contain
  /**
   * Specifies the direction of the main axis for flex items.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=flex
   */
  flexDirection?: "row" | "column" | "row-reverse" | "column-reverse";
  /**
   * The gap between flex items.
   *
   * @see @see https://solid-tv.github.io/solid/#/flow/layout?id=flex
   */
  gap?: number;
  /**
   * The gap between flex rows.
   *
   * @see @see https://solid-tv.github.io/solid/#/flow/layout?id=flex
   */
  rowGap?: number;
  /**
   * The gap between flex columns.
   *
   * @see @see https://solid-tv.github.io/solid/#/flow/layout?id=flex
   */
  columnGap?: number;
  /**
   * Defines the alignment of flex items along the main axis.
   *
   * @see @see https://solid-tv.github.io/solid/#/flow/layout?id=flex
   */
  justifyContent?:
    | "flexStart"
    | "flexEnd"
    | "center"
    | "spaceBetween"
    | "spaceAround"
    | "spaceEvenly";
  /**
   * Applies a linear gradient effect to the element.
   *
   * @see https://solid-tv.github.io/solid/#/essentials/effects
   */
  linearGradient?: LinearGradientProps;
  /**
   * Applies a radial gradient effect to the element.
   *
   * @see https://solid-tv.github.io/solid/#/essentials/effects
   */
  radialGradient?: RadialGradientProps;
  /**
   * The margin on the bottom side of the element for a flexItem.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout
   */
  marginBottom?: number;
  /**
   * The margin on the left side of the element for a flexItem.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout
   */
  marginLeft?: number;
  /**
   * The margin on the right side of the element for a flexItem.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout
   */
  marginRight?: number;
  /**
   * The margin on the top side of the element for a flexItem.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout
   */
  marginTop?: number;
  /**
   * The padding on all sides of the flex element, or an array defining [Top, Right, Bottom, Left] padding.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout
   */
  padding?:
    | number
    | [number, number]
    | [number, number, number]
    | [number, number, number, number];
  /**
   * The margin on all sides of the flex element, or an array defining [Top, Right, Bottom, Left] margins.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout
   */
  margin?:
    | number
    | [number, number]
    | [number, number, number]
    | [number, number, number, number];
  /**
   * The x-coordinate of the element's position.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout
   */
  x: number;
  /**
   * The y-coordinate of the element's position.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout
   */
  y: number;
  /**
   * Throttles key press events by the specified number of milliseconds.
   *
   * @see https://solid-tv.github.io/solid/#/primitives/useFocusManager?id=input-throttling-available-core-212
   */
  throttleInput?: number;
  /**
   * The width of the element.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout
   */
  w: number;
  /**
   * The height of the element.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout
   */
  h: number;
  /**
   * The maximum width of the element.
   */
  maxWidth?: number;
  /**
   * The maximum height of the element.
   */
  maxHeight?: number;
  /**
   * The minimum width of the element.
   */
  minWidth?: number;
  /**
   * The minimum height of the element.
   */
  minHeight?: number;
  /**
   * The z-index of the element, which affects its stacking order.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout
   */
  zIndex?: number;
  /**
   * Defines transitions for animatable properties.
   *
   * @see https://solid-tv.github.io/solid/#/essentials/transitions?id=transitions-animations
   */
  transition?:
    | Record<string, AnimationSettings | undefined | true | false>
    | true
    | false;
  /**
   * Optional handlers for animation events.
   *
   * Available animation events:
   * - 'animating': Fired when the animation starts.
   * - 'stopped': Fired (via setTimeout for the animation duration) when the animation completes.
   *
   * Each event handler is optional and maps to a corresponding event.
   *
   * @see https://solid-tv.github.io/solid/#/essentials/transitions?id=animation-callbacks
   */
  onAnimation?: Partial<Record<AnimationEvents, AnimationEventHandler>>;
  /** Optional handler for when the element is created and rendered.
   *
   * @see https://solid-tv.github.io/solid/#/flow/ondestroy
   */
  onCreate?: (this: ElementNode, el: ElementNode) => void;
  /**
   * Optional handler for when the element is destroyed.
   * It can return a promise to wait for the cleanup to finish before the element is destroyed.
   *
   * @see https://solid-tv.github.io/solid/#/flow/ondestroy
   */
  onDestroy?: (this: ElementNode, el: ElementNode) => Promise<void> | void;
  /**
   * Optional handlers for when the element is rendered—after creation and when switching parents.
   *
   * @see https://solid-tv.github.io/solid/#/primitives/KeepAlive
   */
  onRender?: (this: ElementNode, el: ElementNode) => void;
  /**
   * Optional handlers for when the element is removed from a parent element.
   *
   * @see https://solid-tv.github.io/solid/#/primitives/KeepAlive
   */
  onRemove?: (this: ElementNode, el: ElementNode) => void;
  /** Called as a `transition:` or `in:` transition starts. */
  onIntroStart?: (this: ElementNode, el: ElementNode) => void;
  /** Called as a `transition:` or `in:` transition finishes. */
  onIntroEnd?: (this: ElementNode, el: ElementNode) => void;
  /** Called as a `transition:` or `out:` transition starts. */
  onOutroStart?: (this: ElementNode, el: ElementNode) => void;
  /** Called as a `transition:` or `out:` transition finishes, before the node goes. */
  onOutroEnd?: (this: ElementNode, el: ElementNode) => void;
  /**
   * Listen to Events coming from the renderer
   * @param NodeEvents
   *
   * Available events:
   * - 'loaded'
   * - 'failed'
   * - 'freed'
   * - 'inViewport'
   * - 'outOfViewport'
   *
   * @typedef {'loaded' | 'failed' | 'freed' | 'inViewport' | 'outOfViewport'} NodeEvents
   *
   * @param {Partial<Record<NodeEvents, EventHandler>>} events - An object where the keys are event names from NodeEvents and the values are the respective event handlers.
   * @returns {void}
   *
   * @see https://solid-tv.github.io/solid/#/essentials/events
   */
  onEvent?: OnEvent;

  /**
   * Callback event for when the element is clicked with a mouse.
   * Triggered when `useMouse` is running.
   */
  onMouseClick?: (
    this: ElementNode,
    event: MouseEvent,
    node: ElementNode,
  ) => void;

  /**
   * The individual padding on each side of an element, acting as an override to the `padding` array property.
   * `paddingTop`, `paddingRight`, `paddingBottom`, `paddingLeft`.
   * Only in the new flex engine.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=flex
   */
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  /**
   * Defines the order in which state styles are applied for this element.
   * Overrides the global `Config.stateOrder`.
   */
  stateOrder?: DollarString[];
}

// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export class ElementNode {
  private _authoredColor: RendererNode["color"];
  private _srcDefaultedColor: boolean;
  private _colorTransition: IAnimationController | undefined;

  constructor(name: string) {
    this._type = name === "text" ? NodeType.TextNode : NodeType.Element;
    this.rendered = false;
    // initialize lng with standard properties for v8 optimization
    this.lng = {
      w: undefined,
      h: undefined,
      x: undefined,
      y: undefined,
      alpha: undefined,
      color: undefined,
      shader: undefined,
      clipping: undefined,
      text: undefined,
      ignoreParentAlpha: undefined,
      placeholderColor: undefined,
    };
    this.children = [];

    // Initialize lazy underscore fields explicitly in a fixed order.  This
    // gives every ElementNode the same hidden class on construction; later
    // assignments transition predictably instead of forking shapes by
    // first-touch order.
    this._queueDelete = undefined;
    this._animationQueue = undefined;
    this._animationQueueSettings = undefined;
    this._animationRunning = undefined;
    this._animationGeneration = undefined;
    this._animationCurrent = undefined;
    this._animationStopped = undefined;
    this._animationTargets = undefined;
    this._animationSettings = undefined;
    this._autofocus = undefined;
    this._authoredColor = undefined;
    this._srcDefaultedColor = false;
    this._colorTransition = undefined;
    this._calcWidth = undefined;
    this._calcHeight = undefined;
    this._containsFlexGrow = undefined;
    this._flexBaseSize = undefined;
    this._flexSize = undefined;
    this._parkedAutofocus = undefined;
    this._effects = undefined;
    this._rawShader = undefined;
    this._shaderProps = undefined;
    this._shaderFeatures = undefined;
    this._fontFamily = undefined;
    this._fontWeight = undefined;
    this._id = undefined;
    this._parent = undefined;
    this._states = undefined;
    this._style = undefined;
    this._theme = undefined;
    this._lastAnyKeyPressTime = undefined;
    this._undoStyles = undefined;
    this._stateBase = undefined;
    this._display = undefined;
    this._flexItem = undefined;
    this._sceneParent = undefined;
    this._sceneChildren = undefined;
    this._sceneAttributes = undefined;
    this._sceneForwarded = undefined;
    this._sceneListeners = undefined;
    this._onLayout = undefined;
    this._requiresLayout = false;
    this._focusGen = 0;
  }

  get effects(): StyleEffects | undefined {
    return this.lng.shader;
  }

  /**
   * Commit a built shader-props target back to `this.lng.shader`. When the
   * node is already rendered we either convert the props into a real shader
   * (first time) or self-assign so the DOM renderer's setter reapplies style;
   * pre-render we just attach the bag for the upcoming `render()`.
   */
  _writeShaderTarget(target: unknown) {
    if (this.rendered) {
      if (!this.lng.shader) {
        this.lng.shader = Config.convertToShader(this, target as StyleEffects);
      } else if (isDomRendererActive()) {
        // eslint-disable-next-line no-self-assign -- lng.shader is a setter, force style update
        this.lng.shader = this.lng.shader;
      }
    } else {
      this.lng.shader = target;
    }
  }

  /**
   * Swap a shader convertToShader made when its border width moves to or
   * from 0. For an animated write, `change` holds what animates: a border
   * it adds is swapped in before the animation reads its start values, one
   * it removes stays until the animation stops.
   */
  _syncShaderType(change?: Record<string, unknown>) {
    const props = this._shaderProps;
    if (props === undefined || !this.lng.shader) return;
    const features = this._shaderFeatures!;
    let next = features & SHADOW_FEATURE;
    if (hasBorderWidth(props, change)) next |= BORDER_FEATURE;
    else if (change !== undefined) next |= features & BORDER_FEATURE;
    if (next === features) return;
    this._shaderFeatures = next;
    this.lng.shader = renderer.createShader(
      ROUNDED_SHADER_TYPES[next]!,
      props,
    ) as IRendererShader;
  }

  set effects(v: StyleEffects) {
    if (!SHADERS_ENABLED) return;
    let target = this.lng.shader || {};
    if (this.lng.shader?.props) {
      target = this.lng.shader.props;
    }
    assignEffects(v, target);

    const props = this._shaderProps;
    if (props !== undefined) {
      if (props !== target) assignEffects(v, props);
      this._syncShaderType();
    }

    this._writeShaderTarget(target);
  }

  set id(id: string) {
    this._id = id;
  }

  get id(): string | undefined {
    return this._id;
  }

  /** Callback refs receive the attached node. Use `bind:this` for cleanup. */
  get ref() {
    return this._ref;
  }

  set ref(ref) {
    if (ref === this._ref) return;
    this._ref = ref;
    if (this.rendered && this.parent && typeof ref === "function") ref(this);
  }

  get parent() {
    return this._parent;
  }

  set parent(p) {
    const previous = this._parent;
    this._parent = p;
    if (this.rendered) {
      if (p?.rendered) this._attachRendered(p);
      else if (p) this._parkRendered();
      if (previous !== p) {
        ancestryChanged = true;
        schedulePostMutation();
      }
    }
  }

  /** @internal A move offscreen keeps the backend handle and its descendants alive. */
  _parkRendered() {
    if (
      !this.rendered || this._parkedAutofocus !== undefined || isDestroyedFocusTarget(this)
    ) return;
    this._parkedAutofocus = null;
    parkedRoots.add(this);
    this.lng.parent = null;
    ancestryChanged = true;
    schedulePostMutation();
  }

  _attachRendered(parent: ElementNode) {
    this.lng.parent = parent.lng as IRendererNode;
    const target = this._parkedAutofocus;
    if (target === undefined) return;
    parkedRoots.delete(this);
    this._parkedAutofocus = undefined;
    if (!target) return;
    for (let node: ElementNode | undefined = target; node; node = node.parent) {
      if (node !== this) continue;
      queueAutofocus(target);
      break;
    }
  }

  get height(): number {
    return this.maxHeight || this.h;
  }

  set height(h: number) {
    const changed = this.h !== h;
    this.h = h;
    if (changed) this._queueParentLayout();
  }

  get width(): number {
    return this.maxWidth || this.w;
  }

  set width(w: number) {
    const changed = this.w !== w;
    this.w = w;
    if (changed) this._queueParentLayout();
  }

  /**
   * Whether the element takes part in its parent's flex layout. Set to
   * `false`, the layout leaves it where it is and gives it no room.
   * @default true
   */
  get flexItem(): boolean | undefined {
    return this._flexItem;
  }

  set flexItem(v: boolean | undefined) {
    if (this._flexItem === v) return;
    this._flexItem = v;
    this._queueParentLayout();
  }

  /**
   * A flex parent lays its children out again when one changes size or
   * leaves or joins the layout. Not for the writes a layout makes itself.
   */
  _queueParentLayout() {
    if (layoutDepth !== 0 || !this.rendered) return;
    const parent = this.parent;
    if (parent && parent.requiresLayout()) addToLayoutQueue(parent);
  }

  set fontWeight(v) {
    if (this._fontWeight === v) {
      return;
    }

    this._fontWeight = v;
    this._writeFontFamily();
  }

  get fontWeight() {
    return this._fontWeight;
  }

  set fontFamily(v) {
    this._fontFamily = v;
    this._writeFontFamily();
  }

  get fontFamily() {
    return this._fontFamily;
  }

  /**
   * The renderer's family name from `fontFamily` and `fontWeight`, resolved
   * in one place so either JSX order gives the same name (B17).
   */
  _writeFontFamily() {
    const weight = this._fontWeight as number | string | undefined;
    if (weight === undefined) {
      // No family of its own: before render, undefined lets render's font
      // template fill it in; after render, write what the template gave
      // (Config.fontSettings' family and weight, read at the first text
      // render), not undefined, which the renderer takes as its default.
      const family = this._fontFamily;
      (this.lng as ElementNode).fontFamily =
        family === undefined && this.rendered ? _fontFamilyWithWeight : family;
      return;
    }
    const alias = Config.fontWeightAlias;
    const aliased =
      alias !== undefined && alias !== null
        ? (alias[weight] as number | string | undefined)
        : undefined;
    (this.lng as ElementNode).fontFamily =
      `${this._fontFamily || Config.fontSettings?.fontFamily}${aliased ?? weight}`;
  }

  insertChild(
    node: ElementNode | ElementText | TextNode,
    beforeNode?: ElementNode | ElementText | TextNode | null,
  ) {
    if (node.parent === this) {
      // A keyed move within this parent removes nothing, so onRemove must not run.
      removeItem(this.children, node as ElementNode);
      if (this.requiresLayout()) addToLayoutQueue(this);
    } else if (node.parent) {
      // Moving from another parent: remove it there first.
      node.parent.removeChild(node);
    }

    node.parent = this;

    if (beforeNode) {
      // Like DOM insertBefore. The node has already left `children` above.
      const children = this.children;
      const index = children.indexOf(beforeNode as ElementNode);
      if (index > -1) {
        // In front of beforeNode, the rest moved up one: splice(index, 0,
        // node) without its argument list and result array.
        for (let i = children.length; i > index; i--) {
          children[i] = children[i - 1]!;
        }
        children[index] = node as ElementNode;
        return;
      }
    }

    this.children.push(node as ElementNode);
  }

  removeChild(node: ElementNode | ElementText | TextNode) {
    if (removeItem(this.children, node as ElementNode) > -1) {
      if (isElementNode(node) && node.onRemove) {
        node.onRemove.call(node, node);
      }

      if (this.requiresLayout()) {
        addToLayoutQueue(this);
      }
    }
  }

  get selectedNode(): ElementNode | undefined {
    const selectedIndex = this.selected || 0;

    for (let i = selectedIndex; i < this.children.length; i++) {
      const element = this.children[i];
      if (isElementNode(element)) {
        this.selected = i;
        return element;
      }
    }

    return undefined;
  }

  set shader(
    shaderProps: IRendererShader | [kind: string, props: IRendererShaderProps],
  ) {
    this._rawShader = undefined;
    this._shaderProps = undefined;
    this.lng.shader = isArray(shaderProps)
      ? renderer.createShader(...shaderProps)
      : shaderProps;
  }

  _sendToLightningAnimatable(name: string, value: number) {
    if (
      this.rendered &&
      this.transition &&
      Config.animationsEnabled &&
      (this.transition === true ||
        this.transition[name] ||
        this.transition[getPropertyAlias(name)])
    ) {
      const animationSettings =
        this.transition === true || this.transition[name] === true
          ? undefined
          : this.transition[name] ||
            (this.transition[getPropertyAlias(name)] as
              | undefined
              | AnimationSettings);

      // Flex writes every child's position on each pass, and an unchanged
      // value would still run an animation for the transition's duration.
      const targets = (this._animationTargets ??= {});
      if (targets[name] === value && (this.lng as INode)[name as keyof INode] === value) return;
      targets[name] = value;
      const result = (this.lng as INode).animateProp(
        name,
        value,
        // The renderer retargets a running transition only for the settings
        // object that started it.
        animationSettings || this.animationSettings || defaultTransitionSettings,
      );
      this._fireAnimationEvents(name, value, result);
      return result;
    }

    (this.lng[name as keyof (IRendererNode | INode)] as number | string) =
      value;
  }

  _fireAnimationEvents(
    name: string,
    value: number,
    controller: IAnimationController,
  ) {
    if (!this.onAnimation) return;
    const { animating, stopped } = this.onAnimation;
    if (animating) {
      animating.call(this, name, value);
    }
    if (stopped) {
      // A retarget keeps the controller running and a replacement stops it
      // early, so only the prop's latest transition reports, and only while
      // its node is alive.
      const transition = {};
      const pending = (this._animationStopped ??= {});
      pending[name] = transition;
      void controller.waitUntilStopped().then(() => {
        if (pending[name] !== transition) return;
        delete pending[name];
        if (!(this.lng as INode).destroyed) stopped.call(this, name, value);
      });
    }
  }

  animate(
    props: Partial<AnimateProps>,
    animationSettings?: AnimationSettings,
  ): IAnimationController {
    if (!this.rendered) {
      if (isDev) console.log("NOT RENDERED! CANNOT ANIMATE");
      return { start: () => {} } as IAnimationController;
    }
    return (this.lng as IRendererNode).animate(
      props,
      animationSettings || this.animationSettings || {},
    );
  }

  chain(props: Partial<AnimateProps>, animationSettings?: AnimationSettings) {
    if (this._animationRunning) {
      this._animationQueue = [];
      this._animationRunning = false;
      this._endAnimationChain();
    }

    if (animationSettings) {
      this._animationQueueSettings = animationSettings;
    } else if (!this._animationQueueSettings) {
      this._animationQueueSettings =
        animationSettings || this.animationSettings;
    }
    animationSettings = animationSettings || this._animationQueueSettings;
    this._animationQueue = this._animationQueue || [];
    this._animationQueue.push({ props, animationSettings });
    return this;
  }

  async start() {
    this._endAnimationChain();
    const generation = this._animationGeneration;
    let animation = this._animationQueue!.shift();
    while (animation) {
      this._animationRunning = true;
      const controller = this.animate(
        animation.props,
        animation.animationSettings,
      ).start();
      this._animationCurrent = controller;
      await controller.waitUntilStopped();
      if (generation !== this._animationGeneration) return;
      animation = this._animationQueue!.shift();
    }
    this._animationCurrent = undefined;
    this._animationRunning = false;
    this._animationQueueSettings = undefined;
  }

  // Stopping the current animation resumes the loop awaiting it, which must
  // then exit rather than run the rest of a queue another chain now owns.
  _endAnimationChain() {
    this._animationGeneration = (this._animationGeneration ?? 0) + 1;
    const controller = this._animationCurrent;
    this._animationCurrent = undefined;
    controller?.stop();
  }

  emit(event: string, ...args: any[]): boolean {
    let current = this as ElementNode;
    const capitalizedEvent = `on${event.charAt(0).toUpperCase()}${event.slice(1)}`;

    while (current) {
      const handler = current[capitalizedEvent];
      if (isFunction(handler)) {
        if (handler.call(current, this, ...args) === true) {
          return true;
        }
      }
      current = current.parent!;
    }
    return false;
  }

  setFocus(): void {
    if (isParkedFocusTarget(this) || !isFocusAllowed(this)) return;
    if (this.rendered) {
      // can be 0
      if (this.forwardFocus !== undefined) {
        if (isFunction(this.forwardFocus)) {
          if (this.forwardFocus.call(this, this) !== false) {
            return;
          }
        } else {
          const focusedIndex =
            typeof this.forwardFocus === "number" ? this.forwardFocus : null;
          const nodes = this.children;
          if (focusedIndex !== null && focusedIndex < nodes.length) {
            const child = nodes[focusedIndex];
            isElementNode(child) && child.setFocus();
            return;
          }
        }
      }
      selectFocusPath(this);
      // Delay setting focus so children can render (useful for Row + Column).
      // The post-mutation scheduler applies setActiveElement in its focus phase.
      nextActiveElement = this;
      schedulePostMutation();
    } else {
      this._autofocus = true;
    }
  }

  _layoutOnLoad() {
    const handle = this.lng as IRendererNode;
    handle.on("loaded", () => {
      const parent = this.parent;
      if (
        !parent ||
        this.lng !== handle ||
        isDestroyedFocusTarget(this) ||
        isDestroyedFocusTarget(parent)
      ) return;

      addToLayoutQueue(parent);
      const stage = renderer?.stage;
      if (stage && handle.stage === stage && isElementText(this)) {
        scheduleLateTextLayout(stage);
      }
    });
  }

  getText(this: ElementText) {
    const len = this.children.length;
    if (len === 1) return this.children[0]!.text;
    if (len === 0) return "";
    let result = "";
    for (let i = 0; i < len; i++) {
      result += this.children[i]!.text;
    }
    return result;
  }

  destroy() {
    if (this.onDestroy) {
      const destroyPromise: unknown = this.onDestroy(this);

      // If onDestroy returns a promise, wait for it to resolve before destroying
      // Useful with animations waitUntilStopped method which returns promise
      if (destroyPromise instanceof Promise) {
        void destroyPromise.then(() => this._destroy(), (error: unknown) => {
          this._destroy();
          throw error;
        });
      } else {
        this._destroy();
      }
    } else {
      this._destroy();
    }
  }

  _destroy() {
    this._endAnimationChain();
    if (isINode(this.lng)) {
      if (!this.lng.destroyed) this.lng.destroy();
      if (this._parkedAutofocus !== undefined) {
        parkedRoots.delete(this);
        this._parkedAutofocus = undefined;
      }
      schedulePostMutation();
    }
  }

  set style(style: Styles | undefined) {
    if (isDev && this._style) {
      console.warn("Style already set; update node properties directly instead.");
    }

    if (Config.lockStyles && this._style) {
      return;
    }

    if (!style) {
      return;
    }

    this._style = style;

    // Keys set in JSX are more important
    for (const key in this._style) {
      // be careful of 0 values
      if (this[key as keyof Styles] === undefined) {
        this[key as keyof Styles] = this._style[key as keyof Styles];
      }
    }
  }

  get style(): Styles {
    return this._style || {};
  }

  set theme(styles: Styles | undefined) {
    if (!styles) {
      return;
    }
    this._theme = styles;
    for (const key in styles) {
      this[key as keyof Styles] = styles[key as keyof Styles];
    }
  }

  get theme(): Styles {
    this._theme = this._theme || {};
    return this._theme;
  }

  get hasChildren() {
    return this.children.length > 0;
  }

  _writeAuthoredColor(value: RendererNode["color"]) {
    this._authoredColor = value ?? undefined;
    this._srcDefaultedColor = false;
    if (value == null && this.rendered && this.lng.vector && this._type !== NodeType.TextNode) {
      this._writeVectorColor(0xffffffff);
    } else {
      this._colorTransition = this._sendToLightningAnimatable("color", value as number);
    }
  }

  private _writeVectorColor(value: RendererNode["color"]) {
    // An old source's color transition must not overwrite the new default.
    this._colorTransition?.stop();
    this._colorTransition = undefined;
    this._srcDefaultedColor = false;
    this.lng.color = value;
  }

  _writeVector(value: RendererNode["vector"]) {
    const handle = this.lng;
    const hadVector = handle.vector != null;
    handle.vector = value;
    const hasVector = value != null;
    if (!this.rendered || hadVector === hasVector || this._type === NodeType.TextNode) return;
    if (this._authoredColor !== undefined && !this._srcDefaultedColor) return;
    const hasImage = hasVector || (
      "imageState" in handle ? handle.imageState !== "none" : handle.src || handle.texture
    );
    this._writeVectorColor(this._authoredColor ?? (hasImage ? 0xffffffff : 0));
  }

  set src(src) {
    if (typeof src === "string") {
      this.lng.src = src;
      if (!this.lng.vector && !this.color && this.rendered) {
        this._srcDefaultedColor = true;
        this._colorTransition = this._sendToLightningAnimatable("color", 0xffffffff);
      }
    } else {
      if (typeof this.lng.src === "string") this.lng.src = null;
      if (!this.lng.vector) {
        this._srcDefaultedColor = true;
        this._colorTransition = this._sendToLightningAnimatable("color", 0x00000000);
      }
    }
  }

  get src(): string | null | undefined {
    // Renderer 1.8 widened `src` to `string | Blob | ImageData`. The scene
    // `src` prop only assigns strings or clears the source.
    return this.lng.src as string | null | undefined;
  }

  getChildById(id: string) {
    return this.children.find((c) => c.id === id);
  }

  searchChildrenById(id: string): ElementNode | undefined {
    // traverse all the childrens children
    for (let i = 0; i < this.children.length; i++) {
      const child = this.children[i];
      if (isElementNode(child)) {
        if (child.id === id) {
          return child;
        }

        const found = child.searchChildrenById(id);
        if (found) {
          return found;
        }
      }
    }
  }

  set states(states: NodeStates) {
    this._states = this._states
      ? this._states.merge(states)
      : new States(this._stateChanged.bind(this), states);
    if (this.rendered) {
      this._stateChanged();
    }
  }

  get states(): States {
    this._states = this._states || new States(this._stateChanged.bind(this));
    return this._states;
  }

  get animationSettings(): AnimationSettings | undefined {
    return this._animationSettings || Config.animationSettings;
  }

  set animationSettings(animationSettings: AnimationSettings | undefined) {
    this._animationSettings = animationSettings;
  }

  set hidden(val: boolean) {
    this.alpha = val ? 0 : 1;
  }

  get hidden() {
    return this.alpha === 0;
  }

  get preserve(): boolean {
    return this._queueDelete === 0;
  }

  set preserve(v: boolean) {
    this._queueDelete = v ? 0 : undefined;
  }

  /**
   * Sets the autofocus state of the element.
   * When set to a truthy value, the element will automatically gain focus.
   * You can also set it to a signal to recalculate
   *
   * @param val - A value to determine if the element should autofocus.
   *              A truthy value enables autofocus, otherwise disables it.
   */
  set autofocus(val: any) {
    this._autofocus = val;
    if (val && this.rendered) queueAutofocus(this);
  }

  get autofocus() {
    return this._autofocus;
  }

  /** @internal Whether the node holds back autofocus because its content is hidden. */
  get _suspendAutofocus(): boolean {
    return suspendedAutofocus.has(this);
  }

  /** @internal */
  set _suspendAutofocus(suspended: boolean) {
    if (suspended) {
      if (suspendedAutofocus.has(this)) return;
      suspendedAutofocus.set(this, undefined);
      // Focus already inside leaves on the next pass.
      schedulePostMutation();
      return;
    }
    const target = suspendedAutofocus.get(this);
    suspendedAutofocus.delete(this);
    if (!target) return;
    for (let node: ElementNode | undefined = target; node; node = node.parent) {
      if (node !== this) continue;
      queueAutofocus(target);
      break;
    }
  }

  /** @internal Ends an autofocus suspension without focusing what it held. */
  _discardSuspendedAutofocus() {
    suspendedAutofocus.delete(this);
  }

  /**
   * Specifies the display behavior of an element. 'flex' enables flexbox
   * layout. 'none' takes the element out of its parent's layout and out of
   * drawing, subtree and all, as if it were not mounted, while its nodes,
   * textures and alpha stay; the parent lays out again.
   *
   * @default 'block'
   * @see https://solid-tv.github.io/solid/#/flow/layout?id=flex
   */
  get display(): "flex" | "block" | "none" | undefined {
    return this._display;
  }

  set display(v: "flex" | "block" | "none" | undefined) {
    const was = this._display;
    this._display = v;
    this._requiresLayout = v === "flex" || this._onLayout !== undefined;
    if ((was === "none") !== (v === "none")) {
      this.lng.displayNone = v === "none";
      this._queueParentLayout();
    }
    // Its children may have loaded or changed while it was out of the layout, or
    // laid out as a block: a flex element lays them out again once it is one.
    if (this._requiresLayout && was !== v && this.rendered) addToLayoutQueue(this);
  }

  /**
   * Callback run after flex layout is calculated on flex elements.
   *
   * @see https://solid-tv.github.io/solid/#/flow/layout
   */
  get onLayout():
    | ((this: ElementNode, target: ElementNode) => void)
    | undefined {
    return this._onLayout;
  }

  set onLayout(
    fn: ((this: ElementNode, target: ElementNode) => void) | undefined,
  ) {
    this._onLayout = fn;
    this._requiresLayout = this._display === "flex" || fn !== undefined;
  }

  requiresLayout() {
    return this._requiresLayout;
  }

  set updateLayoutOn(_v: unknown) {
    this.updateLayout();
  }

  get updateLayoutOn() {
    return null;
  }

  updateLayout() {
    layoutDepth++;
    try {
      this._layout();
    } finally {
      layoutDepth--;
    }
  }

  private _layout() {
    if (this.hasChildren) {
      if (isDev) log("Layout: ", this);

      if (this.display === "flex" && this.flexGrow && this.width === 0) {
        return;
      }

      const flexChanged = this.display === "flex" && calculateFlex(this);
      layoutQueue.delete(this);
      const onLayoutChanged =
        isFunction(this.onLayout) && this.onLayout.call(this, this);

      if ((flexChanged || onLayoutChanged) && this.parent) {
        addToLayoutQueue(this.parent);
      }

      if (this._containsFlexGrow === true) {
        // Need to reprocess children
        this.children.forEach((c) => {
          if (c.display === "flex" && isElementNode(c)) {
            // calculating directly to prevent infinite loops recalculating parents
            calculateFlex(c);
            isFunction(c.onLayout) && c.onLayout.call(c, c);
            addToLayoutQueue(this);
          }
        });
      }
    }
  }

  _stateChanged() {
    if (isDev) log("State Changed: ", this, this.states);

    if (isDev) {
      const div = (this.lng as IRendererNode)?.div;
      if (div) {
        if (this.states.length > 0) {
          div.dataset.states = this.states.join(" ");
        } else {
          delete div.dataset.states;
        }
      }
    }

    if (this.forwardStates) {
      // apply states to children first
      const states = this.states.slice() as States;
      this.children.forEach((c) => {
        c.states = states;
      });
    }

    const states = this.states;

    // An empty _undoStyles (left behind once a state style has been undone)
    // must not force the resolution branch: with nothing to undo and no style
    // matching any active state, the branch provably assigns nothing, and it
    // runs on every path element of every focus change.
    if (
      (this._undoStyles !== undefined && this._undoStyles.length > 0) ||
      keyExists(this, states)
    ) {
      let stylesToUndo: { [key: string]: any } | undefined;
      if (this._undoStyles && this._undoStyles.length) {
        stylesToUndo = {};
        this._undoStyles.forEach((styleKey) => {
          // A prop set on the node itself comes back as set, not as its default.
          let fallbackValue = this._stateBase?.[styleKey];
          if (fallbackValue === undefined) fallbackValue = this.theme[styleKey];

          if (fallbackValue === undefined) {
            fallbackValue = this.style[styleKey];
          }

          if (isDev) {
            if (fallbackValue === undefined) {
              console.warn("fallback style key not found: ", styleKey);
            }
          }
          stylesToUndo![styleKey] = fallbackValue;
        });
      }

      const numStates = states.length;
      if (numStates === 0) {
        this._stateBase = undefined;
        Object.assign(this, stylesToUndo);
        this._undoStyles = [];
        return;
      }

      let newStyles: Styles;
      if (numStates === 1) {
        newStyles = this[states[0] as keyof Styles] as Styles;
        this._captureStateBase(newStyles);
        newStyles = stylesToUndo
          ? { ...stylesToUndo, ...newStyles }
          : newStyles;
      } else {
        let sortedStates = states as DollarString[];
        const stateOrder = this.stateOrder || Config.stateOrder;
        if (stateOrder && stateOrder.length > 0) {
          sortedStates = states.slice().sort((a, b) => {
            const aIdx = stateOrder.indexOf(a);
            const bIdx = stateOrder.indexOf(b);

            // If a state is in the stateOrder, it should have higher specificity
            // than states not in the stateOrder.
            if (aIdx !== -1 && bIdx === -1) return 1;
            if (aIdx === -1 && bIdx !== -1) return -1;

            return aIdx - bIdx;
          });
        }

        const stateStyles = sortedStates.reduce((acc, state) => {
          const styles = this[state];
          return styles ? { ...acc, ...styles } : acc;
        }, {} as Styles);
        this._captureStateBase(stateStyles);
        newStyles = stylesToUndo ? { ...stylesToUndo, ...stateStyles } : stateStyles;
      }

      if (newStyles) {
        this._undoStyles = Object.keys(newStyles);
        // Apply transition first
        if (newStyles.transition !== undefined) {
          this.transition = newStyles.transition;
        }

        // Apply the styles
        Object.assign(this, newStyles);
      } else {
        this._undoStyles = [];
      }
    }
  }

  /**
   * Keeps each prop's value from before a state first overrode it, for undo.
   * Values stay until no state is active, as long as the undo list keeps the key.
   */
  _captureStateBase(stateStyles: Styles | undefined) {
    if (!stateStyles) return;
    const base = this._stateBase ??= {};
    for (const key in stateStyles) {
      if (key === "transition" || key in base) continue;
      base[key] = key === "color" && (this.vector || "vector" in stateStyles)
        ? this._authoredColor
        : this[key as keyof this];
    }
  }

  render(topNode?: boolean) {
    // Elements are inserted from the inside out, then rendered from the outside in.
    // Render starts when an element is inserted with a parent that is already renderered.
    const node = this;
    const parent = this.parent;

    if (!parent) {
      console.warn("Parent not set - no node created for: ", this);
      return;
    }

    if (!parent.rendered) {
      console.warn("Parent not rendered yet: ", this);
      return;
    }

    if (parent.requiresLayout()) {
      addToLayoutQueue(parent);
    }

    if (this.rendered) {
      // Attach retained and new children in the same order when a parent first renders.
      if (this._parkedAutofocus !== undefined) this._attachRendered(parent);
      this.onRender?.(this);
      return;
    }

    if (this._states) {
      this._stateChanged();
    }

    const props = node.lng;
    const parentWidth = parent.w || 0;
    const parentHeight = parent.h || 0;

    props.x = props.x || 0;
    props.y = props.y || 0;
    props.parent = parent.lng as IRendererNode;

    if (this.right || this.right === 0) {
      props.x = parentWidth - this.right;
      props.mountX = 1;
    }

    if (this.bottom || this.bottom === 0) {
      props.y = parentHeight - this.bottom;
      props.mountY = 1;
    }

    if (this.center) {
      this.centerX = this.centerY = true;
    }

    if (this.centerX) {
      props.x += parentWidth / 2;
      props.mountX = 0.5;
    }

    if (this.centerY) {
      props.y += parentHeight / 2;
      props.mountY = 0.5;
    }

    if (isElementText(node)) {
      const textProps = props as TextProps;
      if (_fontTemplate === undefined) buildFontTemplate();
      const tpl = _fontTemplate!;
      if (tpl.length > 0) {
        const familyIdx = _fontFamilyIdx;
        const familyWithWeight =
          textProps["fontWeight"] === undefined
            ? _fontFamilyWithWeight
            : undefined;
        for (let i = 0; i < tpl.length; i++) {
          const entry = tpl[i]!;
          const key = entry[0];
          if (textProps[key] === undefined) {
            textProps[key] =
              i === familyIdx && familyWithWeight !== undefined
                ? familyWithWeight
                : entry[1];
          }
        }
      }
      textProps.text = textProps.text || node.getText();

      if (textProps.textAlign && !textProps.contain) {
        console.warn("Text align requires contain: ", node.getText());
      }

      // contain is either width or both
      if (textProps.contain) {
        if (textProps.contain === "both") {
          textProps.maxWidth = textProps.maxWidth ?? textProps.w;
          textProps.maxHeight = textProps.maxHeight ?? textProps.h;
        } else if (textProps.contain === "width") {
          textProps.maxWidth = textProps.maxWidth ?? textProps.w;
        }

        if (!textProps.h && !textProps.maxHeight) {
          textProps.maxLines = textProps.maxLines ?? 99;
        }

        if (!textProps.maxWidth) {
          textProps.maxWidth =
            parentWidth - textProps.x! - (textProps.marginRight || 0);
        }

        if (textProps.contain === "both" && !textProps.maxHeight) {
          textProps.maxHeight =
            parentHeight - textProps.y! - (textProps.marginBottom || 0);
        } else if (textProps.maxLines === 1) {
          textProps.maxHeight =
            textProps.maxHeight || textProps.lineHeight || textProps.fontSize;
        }
        // textProps.w = textProps.h = 0;
      }

      // Can you put effects on Text nodes? Need to confirm...
      // A built shader node (WebGL or the DOM renderer) always has a
      // `shaderType`; a raw StyleEffects props object never does. Only convert
      // the latter — a built shader is already ready to render.
      if (SHADERS_ENABLED && props.shader && !("shaderType" in props.shader)) {
        props.shader = Config.convertToShader(node, props.shader);
      }

      if (isDev) log("Rendering: ", this, props);

      node.lng = renderer.createTextNode(
        props as Partial<ITextNodeProps> & Partial<IRendererTextNodeProps>,
      ) as IRendererTextNode;

      if (parent.requiresLayout()) {
        if (!textProps.maxWidth || !textProps.maxHeight) {
          node._layoutOnLoad();
        }
      }
    } else {
      if (props.vector) {
        props.color = (this._authoredColor ?? 0xffffffff) as number;
        this._srcDefaultedColor = false;
      }
      // If its not an image or texture apply some defaults
      if (!props.texture) {
        // Set width and height to parent less offset
        if (isNaN(props.w as number)) {
          // A flex container that sizes its width to its children (contain on the
          // main axis) should default to 1 rather than filling its parent, so it
          // shrinks to fit content once layout runs.
          let flexFitsWidth = false;
          if (node.display === "flex") {
            const flexDirection = node.flexDirection || "row";
            const isFlexRow =
              flexDirection === "row" || flexDirection === "row-reverse";
            flexFitsWidth = isFlexRow && node.flexBoundary !== "fixed";

            // Every justify mode except flexStart positions children out of the
            // container's free space. Shrinking to fit leaves none, so fall back
            // to filling the parent unless the developer explicitly asked to
            // contain — in which case honor it and warn about the contradiction.
            if (
              flexFitsWidth &&
              node.justifyContent !== undefined &&
              node.justifyContent !== "flexStart"
            ) {
              if (node.flexBoundary === undefined) {
                flexFitsWidth = false;
              } else if (isDev) {
                console.warn(
                  `justifyContent '${node.justifyContent}' has no free space to distribute on a flexBoundary 'contain' container without an explicit width: `,
                  this,
                );
              }
            }
          }

          if (node.flexGrow || flexFitsWidth) {
            props.w = 0;
          } else {
            props.w = parentWidth - props.x;
          }
          node._calcWidth = true;
        }

        if (isNaN(props.h as number)) {
          props.h = parentHeight - props.y;
          node._calcHeight = true;
        }

        if (!props.color && !props.src && !props.vector) {
          // Default color to transparent - If you later set a src, you'll need
          // to set color '#ffffffff'
          props.color = 0x00000000;
        }
      }

      if (SHADERS_ENABLED && props.shader && !("shaderType" in props.shader)) {
        props.shader = Config.convertToShader(node, props.shader);
      }

      if (isDev) log("Rendering: ", this, props);

      node.lng = renderer.createNode(
        props as Partial<INodeProps> & Partial<IRendererNodeProps>,
      );
    }

    node.rendered = true;
    if (isDev) {
      // Store props so we can recreate raw renderer code
      node._rendererProps = props;
    }

    if (node.autosize && parent.requiresLayout()) {
      node._layoutOnLoad();
    }

    const ref = this._ref;
    if (typeof ref === "function") ref(this);
    this.onCreate?.(this);
    this.onRender?.(this);

    if (node.onEvent) {
      const onEvent = node.onEvent;
      // Own enumerable keys in order, as Object.entries gave them.
      for (const name in onEvent) {
        if (!hasOwnProperty.call(onEvent, name)) continue;
        const handler = onEvent[name as keyof OnEvent]!;
        if (typeof node.lng.on === "function") {
          node.lng.on(name, (_inode, data) => handler.call(node, node, data));
        }
      }
    }

    const div: HTMLElement | undefined = (node.lng as IRendererNode)?.div;
    if (isDev && div) {
      div.element = node;
      if (node._states && node._states.length > 0) {
        div.dataset.states = node._states.join(" ");
      }
    }

    if (node._type === NodeType.Element) {
      // only element nodes will have children that need rendering
      const numChildren = node.children.length;
      for (let i = 0; i < numChildren; i++) {
        const c = node.children[i];
        if (isDev) assertTruthy(c, "Child is undefined");
        // Text elements sneak in from Solid creating tracked nodes
        if (isElementNode(c)) {
          c.render();
        }
      }
    }
    if (topNode) {
      // Schedule one post-mutation pass; <For> may add many children in one
      // tick, but the scheduler dedupes and runs everything once.
      schedulePostMutation();
    }

    if (node.autofocus) queueAutofocus(node);
  }
}

for (const key of LightningRendererNumberProps) {
  Object.defineProperty(ElementNode.prototype, key, {
    get(): number {
      return this.lng[key];
    },
    set(this: ElementNode, v: number) {
      this._sendToLightningAnimatable(key, v);
    },
  });
}

for (const key of LightningRendererNonAnimatingProps) {
  Object.defineProperty(ElementNode.prototype, key, {
    get(): unknown {
      return this.lng[key];
    },
    set(v: unknown) {
      this.lng[key] = v;
    },
  });
}

export function createRawShaderAccessor<T>(key: keyof StyleEffects) {
  return {
    set(this: ElementNode, value: T | undefined) {
      if (value == null) {
        const raw = this._rawShader;
        if (raw?.key === key) {
          this._rawShader = undefined;
          // An explicit shader can replace this one without changing its type.
          if (this.lng.shader === raw.shader) this.lng.shader = null;
        }
        return;
      }
      this.shader = [key, value as unknown as IRendererShaderProps];
      const shader = this.lng.shader;
      if (shader) this._rawShader = { key, shader };
    },

    get(this: ElementNode) {
      return this.shader;
    },
  };
}

export function shaderAccessor<T extends Record<string, any> | number>(
  key:
    | "border"
    | "shadow"
    | "rounded"
    | "borderBottom"
    | "borderLeft"
    | "borderRight"
    | "borderTop",
) {
  return {
    set(this: ElementNode, value: T) {
      let target = this.lng.shader || {};
      this._effects = this._effects || {};
      this._effects[key] = value;

      let animationSettings: AnimationSettings | undefined;

      if (this.lng.shader?.props) {
        target = this.lng.shader.props;
        const transitionKey = key === "rounded" ? "borderRadius" : key;
        if (
          this.transition &&
          (this.transition === true || this.transition[transitionKey])
        ) {
          target = {};
          animationSettings =
            this.transition === true || this.transition[transitionKey] === true
              ? undefined
              : (this.transition[transitionKey] as
                  | undefined
                  | AnimationSettings);
        }
      }

      assignShaderProp(key, value, target);

      const props = this._shaderProps;
      if (props !== undefined) {
        const animated = target !== this.lng.shader?.props;
        if (animated) this._syncShaderType(target);
        if (props !== target) assignShaderProp(key, value, props);
        if (!animated) this._syncShaderType();
      }

      this._writeShaderTarget(target);

      if (animationSettings) {
        const animation = this.animate(
          { shaderProps: target },
          animationSettings,
        ).start();
        if (props !== undefined) {
          void animation.waitUntilStopped().then(() => this._syncShaderType());
        }
      }
    },
    get(this: ElementNode) {
      return this._effects?.[key];
    },
  };
}

if (isDev) {
  ElementNode.prototype.lngTree = function () {
    return logRenderTree(this);
  };
}

Object.defineProperties(ElementNode.prototype, {
  color: {
    get(this: ElementNode) { return this.lng.color; },
    set(this: ElementNode, value: RendererNode["color"]) { this._writeAuthoredColor(value); },
  },
  vector: {
    get(this: ElementNode) { return this.lng.vector; },
    set(this: ElementNode, value: RendererNode["vector"]) { this._writeVector(value); },
  },
  border: shaderAccessor<BorderStyle>("border"),
  borderBottom: shaderAccessor<BorderStyle>("borderBottom"),
  borderTop: shaderAccessor<BorderStyle>("borderTop"),
  borderLeft: shaderAccessor<BorderStyle>("borderLeft"),
  borderRight: shaderAccessor<BorderStyle>("borderRight"),
  shadow: shaderAccessor<ShadowProps>("shadow"),
  rounded: shaderAccessor<BorderRadius>("rounded"),
  // Alias for rounded
  borderRadius: shaderAccessor<BorderRadius>("rounded"),
  linearGradient:
    createRawShaderAccessor<LinearGradientProps>("linearGradient"),
  radialGradient:
    createRawShaderAccessor<RadialGradientProps>("radialGradient"),
});
