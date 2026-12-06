// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.
// Ported from SolidTV; adapted for Svelte reactivity and listener cleanup.

import type { INode } from "@solidtv/renderer";
import { getAllContexts, onMount, untrack } from "svelte";
import { Config, isDev } from "./config.js";
import type {
  IRendererNode,
  IRendererStage,
} from "./dom-renderer/domRendererTypes.js";
export type * from "./focusKeyTypes.js";
import { hasParkedRoots, type ElementNode } from "./elementNode.js";
import type { KeyNameOrKeyCode, KeyMap } from "./focusKeyTypes.js";
import { isFunction } from "./utils.js";
import { activeElement, setActiveElement } from "./activeElement.js";
import { createFocusSignal } from "./focusSignal.js";

type KeyMapEntries = Partial<Record<KeyNameOrKeyCode, string>>;

// Codes as well as names: webOS 3's Chrome 38 and Tizen 3's Chromium 47 have
// no `KeyboardEvent.key`. Back is 461 on webOS and 10009 on Tizen.
const defaultKeyMapEntries: KeyMapEntries = Object.assign(Object.create(null), {
  ArrowLeft: "Left",
  ArrowRight: "Right",
  ArrowUp: "Up",
  ArrowDown: "Down",
  37: "Left",
  38: "Up",
  39: "Right",
  40: "Down",
  Enter: "Enter",
  13: "Enter",
  l: "Last",
  " ": "Space",
  Backspace: "Back",
  GoBack: "Back",
  BrowserBack: "Back",
  XF86Back: "Back",
  8: "Back",
  461: "Back",
  10009: "Back",
  Escape: "Escape",
  27: "Escape",
  MediaPlayPause: "MediaPlayPause",
  MediaPlay: "MediaPlay",
  MediaPause: "MediaPause",
  MediaStop: "MediaStop",
  MediaRewind: "MediaRewind",
  MediaFastForward: "MediaFastForward",
  MediaTrackPrevious: "MediaTrackPrevious",
  MediaTrackNext: "MediaTrackNext",
  MediaRecord: "MediaRecord",
  // Older Samsung TVs expose transport keys only by code.
  10252: "MediaPlayPause",
  415: "MediaPlay",
  19: "MediaPause",
  413: "MediaStop",
  412: "MediaRewind",
  417: "MediaFastForward",
  10232: "MediaTrackPrevious",
  10233: "MediaTrackNext",
  416: "MediaRecord",
});

const flattenKeyMap = (keyMap: Partial<KeyMap>): KeyMapEntries => {
  const entries: KeyMapEntries = Object.assign(
    Object.create(null),
    defaultKeyMapEntries,
  );
  for (const [key, value] of Object.entries(keyMap)) {
    if (Array.isArray(value)) {
      value.forEach((v) => {
        entries[v] = key;
      });
    } else if (value === null) {
      // Unmap every key mapped to this name, defaults included (B4). The
      // entry keyed by the name itself goes too, as it always did.
      for (const mapped in entries) {
        if (entries[mapped] === key) delete entries[mapped];
      }
      delete entries[key];
    } else {
      entries[value as KeyNameOrKeyCode] = key;
    }
  }
  return entries;
};

// The handler prop names dispatch looks up for one key, built at the key's
// first event (per mapped name, or per `e.key` of an unmapped key) so that no
// event concatenates strings.
interface HandlerNames {
  /** `on<Name>`; undefined for an unmapped key, which only onKeyPress hears. */
  on: string | undefined;
  onRelease: string | undefined;
  onCapture: string;
  onCaptureRelease: string;
}

const mappedHandlerNames = new Map<string, HandlerNames>();
const unmappedHandlerNames = new Map<string, HandlerNames>();

let needFocusDebugStyles = true;
const addFocusDebug = (
  prevFocusPath: ElementNode[],
  newFocusPath: ElementNode[],
) => {
  if (typeof document === "undefined") return;
  if (needFocusDebugStyles && document.head) {
    const style = document.createElement("style");
    style.type = "text/css";
    style.innerHTML = `
      [data-focus="3"] {
        border: 2px solid rgba(255, 33, 33, 0.2);
        border-radius: 5px;
        transition: border-color 0.3s ease;
      }

      [data-focus="2"] {
        border: 2px solid rgba(255, 33, 33, 0.4);
        border-radius: 5px;
        transition: border-color 0.3s ease;
      }

      [data-focus="1"] {
        border: 4px solid rgba(255, 33, 33, 0.9);
        border-radius: 5px;
        transition: border-color 0.5s ease;
      }
    `;
    document.head.appendChild(style);
    needFocusDebugStyles = false;
  }

  prevFocusPath.forEach((elm) => {
    elm.data = {
      ...elm.data,
      focus: undefined,
    };
  });

  newFocusPath.forEach((elm, i) => {
    elm.data = {
      ...elm.data,
      focus: i + 1,
    };
  });
};

// ---------------------------------------------------------------------------
// Focus History
// ---------------------------------------------------------------------------

export interface FocusHistoryEntry {
  timestamp: number;
  keyPressed: string | number | undefined;
  mappedKey: string | undefined;
  prev: ElementNode | undefined;
  next: ElementNode;
}

const MAX_FOCUS_HISTORY = 50;
const focusHistory: FocusHistoryEntry[] = [];

/**
 * WeakMap keyed by ElementNode so entries are automatically eligible for GC
 * when the element is no longer referenced elsewhere.
 */
const elementFocusData = new WeakMap<
  ElementNode,
  { focusCount: number; lastFocusedAt: number }
>();

/**
 * The key that triggered the most recent (non-throttled) propagation pass.
 * One record, updated in place: history entries copy its fields.
 */
const _pendingHistoryKey: {
  keyPressed: string | number | undefined;
  mappedKey: string | undefined;
} = { keyPressed: undefined, mappedKey: undefined };

const getElementLabel = (elm: ElementNode | undefined): string => {
  if (!elm) return "None";
  // ElementNode exposes _id internally; componentName comes from the Babel devtools plugin
  const id = elm.id ?? elm._id;
  return id ?? elm.componentName ?? "Unknown";
};

const recordFocusHistory = (
  next: ElementNode,
  prev: ElementNode | undefined,
): void => {
  if (isDev && Config.focusHistoryDebug > 0) {
    const now = nowMs();

    // Update WeakMap metadata for the element gaining focus
    const existing = elementFocusData.get(next);
    elementFocusData.set(next, {
      focusCount: (existing?.focusCount ?? 0) + 1,
      lastFocusedAt: now,
    });

    const entry: FocusHistoryEntry = {
      timestamp: now,
      keyPressed: _pendingHistoryKey.keyPressed,
      mappedKey: _pendingHistoryKey.mappedKey,
      prev,
      next,
    };

    focusHistory.push(entry);
    if (focusHistory.length > MAX_FOCUS_HISTORY) {
      focusHistory.shift();
    }

    printFocusHistory(Config.focusHistoryDebug);
  }
};

/** Returns a snapshot of the focus history ring buffer (up to 50 entries). */
export const getFocusHistory = (): Readonly<FocusHistoryEntry[]> =>
  focusHistory;

/**
 * Prints the last `count` focus history entries as a console.table.
 * Callable at any time from the browser console:  `printFocusHistory(20)`
 */
export const printFocusHistory = (count: number): void => {
  const entries = focusHistory.slice(-count);
  console.table(
    entries.map((e) => ({
      prev: getElementLabel(e.prev),
      key: e.mappedKey ?? e.keyPressed ?? "—",
      next: getElementLabel(e.next),
      nextElm: e.next,
      nextDiv: (e.next.lng as IRendererNode).div,
    })),
  );

  // 2. Expose the most recent element for easy inspection
  const lastEntry = entries[entries.length - 1];
  if (lastEntry) {
    const lastElm = (lastEntry.next.lng as IRendererNode)?.div;
    if (lastElm) {
      (globalThis as typeof globalThis & { $f?: HTMLElement }).$f = lastElm;
    }
  }
};

// ---------------------------------------------------------------------------

/**
 * Built-in "apply focus" routine: diffs the focus path, fires
 * `onFocus`/`onBlur`/`onFocusChanged`, records history, then publishes the
 * active element through the `Config.setActiveElement` hook.
 *
 * This is what `ElementNode.setFocus()` ultimately invokes. It is intentionally
 * *not* the public `setActiveElement` export — that name is the raw signal
 * setter (see {@link ./activeElement.ts}). Keeping them separate is what stops
 * a custom `Config.setActiveElement` (wired to a setter) from recursing back
 * through the focus-path logic.
 */
export const setActiveElementCore = (elm: ElementNode) => {
  if (isDestroyedFocusTarget(elm) || isParkedFocusTarget(elm)) return;
  untrack(() => {
    const prev = activeElement();
    if (elm === prev) return;
    updateFocusPath(elm, prev);
    recordFocusHistory(elm, prev);
    // Reset key attribution so programmatic focus changes show '—' for key fields
    _pendingHistoryKey.keyPressed = undefined;
    _pendingHistoryKey.mappedKey = undefined;
    Config.setActiveElement(elm);
  });
};

export const [focusPath, setFocusPath] = createFocusSignal<ElementNode[]>([]);

/** @internal */
export function isDestroyedFocusTarget(node: ElementNode): boolean {
  const handle = node.lng as INode;
  return handle.destroyed || handle.stage?.root?.destroyed === true;
}

/** @internal */
export function isParkedFocusTarget(node: ElementNode): boolean {
  if (!hasParkedRoots()) return false;
  for (let current: ElementNode | undefined = node; current; current = current.parent) {
    if (current._parkedAutofocus !== undefined) return true;
  }
  return false;
}

function isBlockedFocusPath(path: ElementNode[]): boolean {
  if (!hasParkedRoots()) return false;
  // The leaf can move again before the published path drops its old ancestor.
  for (let i = 0; i < path.length; i++) {
    const node = path[i]!;
    if (node._parkedAutofocus !== undefined || node.parent !== path[i + 1]) return true;
  }
  return false;
}

function dropDestroyedFocusState(node: ElementNode) {
  // The scene node is gone, so don't run style transitions on it.
  const states = node._states;
  const index = states?.indexOf(Config.focusStateKey) ?? -1;
  if (index >= 0) states?.splice(index, 1);
}

/**
 * The index of the first path node whose ancestry up the path is intact and
 * live, or the path's length when only the scene root is left, which holds
 * nothing to hand focus to.
 */
function firstAttached(path: ElementNode[]): number {
  let first = path.length;
  for (let i = path.length - 2; i >= 0; i--) {
    const node = path[i]!;
    if (isDestroyedFocusTarget(node) || node.parent !== path[i + 1]) break;
    first = i;
  }
  return first;
}

/** The outermost node on the path that keeps hidden content mounted, or -1. */
function hiddenAncestor(path: ElementNode[]): number {
  for (let i = path.length - 1; i >= 0; i--) if (path[i]!._suspendAutofocus) return i;
  return -1;
}

/** Whether the leaf no longer reaches the root its path ends at. */
function isRemoved(path: ElementNode[]): boolean {
  const root = path[path.length - 1];
  for (let node: ElementNode | undefined = path[0]; node; node = node.parent) if (node === root) return false;
  return true;
}

/** @internal */
export function clearDestroyedFocus(): void {
  untrack(() => {
    const path = focusPath();
    const leaf = path[0];
    const parked = leaf !== undefined && isParkedFocusTarget(leaf);
    const hidden = hiddenAncestor(path);
    if (leaf && (parked || hidden !== -1 || isDestroyedFocusTarget(leaf) || isRemoved(path))) {
      // Hand focus to the nearest ancestor still in the scene and shown, whose
      // forwardFocus can pick a surviving child without leaving the remote with
      // an empty path. A removed node can stay alive while its onDestroy runs.
      const keep = hidden !== -1 ? hidden + 1 : firstAttached(path);
      const survivor = path[keep];
      if (parked && survivor) {
        updateFocusPath(survivor, leaf);
      } else {
        for (let i = 0; i < keep; i++) {
          const node = path[i]!;
          if (isDestroyedFocusTarget(node)) dropDestroyedFocusState(node);
          else node._states?.remove(Config.focusStateKey);
        }
        setFocusPath(path.slice(keep));
      }
      setActiveElement(survivor);
      if (survivor?.rendered) survivor.setFocus();
      return;
    } else if (leaf) {
      // A retained leaf can have new ancestors without any node being destroyed.
      for (let i = 0; i < path.length; i++) {
        const node = path[i]!;
        if (
          node.parent !== path[i + 1] ||
          (i > 0 && isDestroyedFocusTarget(node))
        ) {
          updateFocusPath(leaf, leaf);
          break;
        }
      }
    }
    const current = activeElement();
    if (current && (isDestroyedFocusTarget(current) || isParkedFocusTarget(current))) {
      setActiveElement(undefined);
    } else if (current) {
      followMovedFocus(current);
    }
  });
}

export function clearFocusForStage(stage: IRendererStage): void {
  untrack(() => {
    const path = focusPath();
    const retained = path.filter((node) => {
      if ((node.lng as IRendererNode).stage !== stage) return true;
      dropDestroyedFocusState(node);
      return false;
    });
    if (retained.length !== path.length) setFocusPath(retained);
    if ((activeElement()?.lng as IRendererNode | undefined)?.stage === stage) {
      setActiveElement(undefined);
    }
  });
}

type SelectionListener = (
  this: ElementNode,
  index: number,
  element: ElementNode,
  active: ElementNode,
  lastIndex?: number,
) => void;

/**
 * A list's `selected` names the child focus goes through. Its key handlers
 * keep it current; focus requested another way (setFocus, autofocus, a
 * pointer, a restored page) updates every list above the target here, as it
 * is requested, and tells each list, which scrolls or moves its window as a
 * key press would.
 *
 * @internal
 */
export function selectFocusPath(node: ElementNode): void {
  for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
    const selected = parent.selected;
    if (typeof selected !== "number" || parent.children[selected] === child) continue;
    const index = parent.children.indexOf(child);
    if (index === -1) continue;
    parent.selected = index;
    (parent.onSelectedChanged as SelectionListener | undefined)?.call(parent, index, parent, child, selected);
  }
}

// Where each list's focused child was at the end of the last pass.
const focusedIndex = new WeakMap<ElementNode, number>();

/**
 * Items added, removed or reordered under focus move the focused child's
 * index in each list above it. A list still selecting the child's old index
 * follows it there; one whose selection moved on purpose, such as by
 * `scrollToIndex` without focus, keeps its own. A virtual list, which keeps
 * a `cursor`, rebuilds its own window around it instead.
 */
function followMovedFocus(leaf: ElementNode) {
  for (let child = leaf, parent = leaf.parent; parent; child = parent, parent = parent.parent) {
    const selected = parent.selected;
    if (typeof selected !== "number" || parent.cursor !== undefined) continue;
    const index = parent.children[selected] === child ? selected : parent.children.indexOf(child);
    if (index !== -1 && index !== selected && focusedIndex.get(parent) === selected) {
      parent.selected = index;
      (parent.onSelectedChanged as SelectionListener | undefined)?.call(parent, index, parent, child, selected);
    }
    focusedIndex.set(parent, index);
  }
}

const updateFocusPath = (
  currentFocusedElm: ElementNode,
  prevFocusedElm: ElementNode | undefined,
) => {
  let current: ElementNode | undefined = currentFocusedElm;
  // fp escapes through the focusPath signal, so it must be a fresh array; the
  // membership test below runs on paths of a handful of elements every single
  // keypress, where a linear scan beats allocating and hashing a Set.
  const fp: ElementNode[] = [];
  while (current) {
    if (
      !current.states.has(Config.focusStateKey) ||
      (current === currentFocusedElm && current !== prevFocusedElm)
    ) {
      current.states.add(Config.focusStateKey);
      current.onFocus?.call(
        current,
        currentFocusedElm,
        prevFocusedElm,
        current,
      );
      current.onFocusChanged?.call(
        current,
        true,
        currentFocusedElm,
        prevFocusedElm,
        current,
      );
    }
    fp.push(current);
    current = current.parent;
  }

  const prevFp = focusPath();
  for (let i = 0; i < prevFp.length; i++) {
    const elm = prevFp[i]!;
    if (fp.indexOf(elm) === -1) {
      if (isDestroyedFocusTarget(elm)) {
        dropDestroyedFocusState(elm);
        continue;
      }
      elm.states.remove(Config.focusStateKey);
      elm.onBlur?.call(elm, currentFocusedElm, prevFocusedElm!, elm);
      elm.onFocusChanged?.call(
        elm,
        false,
        currentFocusedElm,
        prevFocusedElm,
        elm,
      );
    }
  }

  if (Config.focusDebug) {
    addFocusDebug(prevFp, fp);
  }

  setFocusPath(fp);
};

let lastGlobalKeyPressTime = 0;
let keyPresses = 0;

/** @internal Counts key presses, so work done on the viewer's behalf can stop once they act. */
export const keyPressCount = (): number => keyPresses;
let lastPressedName: KeyNameOrKeyCode | undefined;
let lastPressedCode: KeyNameOrKeyCode | undefined;

const nowMs = () => globalThis.performance?.now?.() ?? Date.now();

// Per-element throttleInput applies to key presses only, like the global
// Config.throttleInput: a release is never dropped and never starts a window
// (B3).
const isElementThrottled = (
  elm: ElementNode,
  sameKey: boolean,
  currentTime: number,
): boolean =>
  elm.throttleInput !== undefined &&
  sameKey &&
  elm._lastAnyKeyPressTime !== undefined &&
  currentTime - elm._lastAnyKeyPressTime < elm.throttleInput;

const propagateKeyPress = (
  e: KeyboardEvent,
  mappedEvent?: string,
  isUp: boolean = false,
): boolean => {
  const currentTime = nowMs();
  let sameKey = false;
  if (!isUp) {
    keyPresses++;
    const name = keyNameId(e);
    const code = keyCodeId(e);
    sameKey = (name !== undefined && name === lastPressedName) ||
      (code !== undefined && code === lastPressedCode);
    lastPressedName = name;
    lastPressedCode = code;
  }

  if (!isUp && Config.throttleInput) {
    if (
      sameKey &&
      currentTime - lastGlobalKeyPressTime < Config.throttleInput
    ) {
      if (isDev && Config.keyDebug) {
        console.log(
          `Keypress throttled by global Config.throttleInput: ${Config.throttleInput}ms`,
        );
      }
      // Dropped on purpose, so consumed: the same answer an element's own
      // throttleInput gives below, and what a host asking through
      // Config.preventDefaultOnHandledKeys needs to hear.
      return true;
    }
    lastGlobalKeyPressTime = currentTime;
  }

  // Keyup events don't trigger focus changes, so don't record their key.
  if (!isUp) {
    _pendingHistoryKey.keyPressed = e.key || e.keyCode;
    _pendingHistoryKey.mappedKey = mappedEvent;
  }

  const fp = focusPath();
  if (fp.length === 0 || isBlockedFocusPath(fp)) return false;

  // The handler prop names for this key, built at its first event. This and
  // the two walks below are written out here rather than in helpers: a
  // helper with this one call site becomes a closure per event under
  // terser's default reduce_funcs.
  const keyBase = mappedEvent || e.key;
  const names = mappedEvent ? mappedHandlerNames : unmappedHandlerNames;
  let handlerNames = names.get(keyBase);
  if (handlerNames === undefined) {
    handlerNames = {
      on: mappedEvent ? "on" + keyBase : undefined,
      onRelease: mappedEvent ? "on" + keyBase + "Release" : undefined,
      onCapture: "onCapture" + keyBase,
      onCaptureRelease: "onCapture" + keyBase + "Release",
    };
    names.set(keyBase, handlerNames);
  }

  // Capture phase: walk the focus path root→leaf. A capture handler that
  // returns true claims the event, as does an element that is rate-limited.
  let finalFocusElm = fp[0]!;
  const captureEvent = isUp
    ? handlerNames.onCaptureRelease
    : handlerNames.onCapture;
  const captureKey = isUp ? "onCaptureKeyRelease" : "onCaptureKey";

  for (let i = fp.length - 1; i >= 0; i--) {
    const elm = fp[i]!;
    if (!isUp && isElementThrottled(elm, sameKey, currentTime)) return true;

    const captureHandler = elm[captureEvent] || elm[captureKey];
    if (
      isFunction(captureHandler) &&
      captureHandler.call(elm, e, elm, finalFocusElm, mappedEvent) === true
    ) {
      if (!isUp) elm._lastAnyKeyPressTime = currentTime;
      return true;
    }
  }

  // Bubble phase: walk the focus path leaf→root, reading its leaf again as
  // the capture phase did. lastHandlerSeen is the last element that had
  // *any* matching handler, for the no-handler debug log.
  finalFocusElm = fp[0]!;
  const eventHandlerKey = isUp ? handlerNames.onRelease : handlerNames.on;
  let lastHandlerSeen: ElementNode | undefined;

  for (let i = 0; i < fp.length; i++) {
    const elm = fp[i]!;
    if (!isUp && isElementThrottled(elm, sameKey, currentTime)) return true;

    let handled = false;
    if (eventHandlerKey) {
      const eventHandler = elm[eventHandlerKey];
      if (isFunction(eventHandler)) {
        lastHandlerSeen = elm;
        handled =
          eventHandler.call(elm, e, elm, finalFocusElm, mappedEvent) === true;
      }
    }
    if (!handled && !isUp) {
      const fallbackHandler = elm.onKeyPress;
      if (isFunction(fallbackHandler)) {
        lastHandlerSeen = elm;
        handled =
          fallbackHandler.call(elm, e, mappedEvent, elm, finalFocusElm) ===
          true;
      }
    }

    if (handled) {
      if (!isUp) elm._lastAnyKeyPressTime = currentTime;
      return true;
    }
  }

  if (isDev && Config.keyDebug && !isUp) {
    const detail = `key="${e.key}", mappedEvent=${mappedEvent}, isUp=${isUp}`;
    if (lastHandlerSeen) {
      console.log(`Keypress bubbled, ${detail}`, lastHandlerSeen);
    } else {
      console.log(`No event handler available for keypress: ${detail}`);
    }
  }

  return false;
};

// `key` is not a stable identity for a physical key across key-down and key-up.
// webOS reports Back's key-down as { key: 'GoBack', keyCode: 461 } and its
// key-up as { key: 'Unidentified', keyCode: 461 } — same key, two names, with
// only the keyCode shared. So a key is identified by *every* name its event
// carries, and two events are the same key if any identity matches.
const UNIDENTIFIED = "Unidentified";

// An event's two identities, read as two values so that key dispatch builds
// no array; undefined when the event does not carry that one.
// 'Unidentified' names no particular key. Treating it as an identity would
// conflate every key that reports it.
const keyNameId = (e: KeyboardEvent): KeyNameOrKeyCode | undefined =>
  e.key && e.key !== UNIDENTIFIED ? e.key : undefined;
const keyCodeId = (e: KeyboardEvent): KeyNameOrKeyCode | undefined =>
  e.keyCode ? e.keyCode : undefined;

const keyIdentities = (
  keyOrEvent: KeyboardEvent | KeyNameOrKeyCode,
): KeyNameOrKeyCode[] => {
  if (typeof keyOrEvent !== "object") return [keyOrEvent];
  const ids: KeyNameOrKeyCode[] = [];
  const name = keyNameId(keyOrEvent);
  if (name !== undefined) ids.push(name);
  const code = keyCodeId(keyOrEvent);
  if (code !== undefined) ids.push(code);
  return ids;
};

// Keys whose auto-repeat key-downs are dropped before propagation.
//
// A hold action typically moves focus (opening a context menu, say) while the
// key is still physically down. Two things then go wrong, and neither can be
// fixed by the element that owns the hold, because it is no longer in the focus
// path: the trailing auto-repeats propagate down the *new* focus path and fire
// whatever just took focus, and the key-up goes there too, so the owner's
// release handler never runs.
//
// Both are propagation concerns, so the latch lives here. The release callback
// is what lets a suppressor still learn about a key-up it can no longer receive
// through the focus path.
type Suppression = {
  ids: KeyNameOrKeyCode[];
  onRelease?: () => void;
};

// Indexed under every identity of the suppressed key, so a key-up naming the
// key differently still finds it. Entries for one key share a Suppression.
const suppressedKeys = new Map<KeyNameOrKeyCode, Suppression>();

// An event's entry in a map keyed by key identity: looked up under its name,
// then its keyCode (keyNameId, keyCodeId), either of which may be undefined.
const findByIdentity = <T>(
  map: Map<KeyNameOrKeyCode, T>,
  name: KeyNameOrKeyCode | undefined,
  code: KeyNameOrKeyCode | undefined,
): T | undefined => {
  let found: T | undefined;
  if (name !== undefined) found = map.get(name);
  if (found === undefined && code !== undefined) found = map.get(code);
  return found;
};

const findSuppression = (
  name: KeyNameOrKeyCode | undefined,
  code: KeyNameOrKeyCode | undefined,
): Suppression | undefined => findByIdentity(suppressedKeys, name, code);

// Keys down with no key-up yet, for Config.inferKeyRepeat: when each last sent
// a key-down. Indexed under every identity like suppressedKeys, so a key-up
// naming the key differently (webOS Back) still ends the press.
type HeldKey = { ids: KeyNameOrKeyCode[]; time: number };
const heldKeys = new Map<KeyNameOrKeyCode, HeldKey>();

// Marks a key-down as a repeat when it follows a key-down of the same key,
// with no key-up between, by less than `windowMs`. An own property shadows
// KeyboardEvent.repeat for handlers. A native event may be immutable, so the
// manager still uses the inferred value even when it cannot publish it there.
const inferRepeat = (
  e: KeyboardEvent,
  name: KeyNameOrKeyCode | undefined,
  code: KeyNameOrKeyCode | undefined,
  windowMs: number,
): boolean => {
  const now = nowMs();
  const held = findByIdentity(heldKeys, name, code);
  if (held === undefined) {
    const ids = keyIdentities(e);
    const entry: HeldKey = { ids, time: now };
    for (let i = 0; i < ids.length; i++) heldKeys.set(ids[i]!, entry);
    return e.repeat;
  }
  const repeat = e.repeat || now - held.time < windowMs;
  held.time = now;
  if (repeat && !e.repeat) {
    Reflect.defineProperty(e, "repeat", { value: true });
  }
  return repeat;
};

const releaseHeldKey = (
  name: KeyNameOrKeyCode | undefined,
  code: KeyNameOrKeyCode | undefined,
): void => {
  const held = findByIdentity(heldKeys, name, code);
  if (!held) return;
  const ids = held.ids;
  for (let i = 0; i < ids.length; i++) heldKeys.delete(ids[i]!);
};

const liftSuppression = (found: Suppression | undefined): void => {
  if (!found) return;
  // Drop every alias, not just the one that matched.
  const ids = found.ids;
  for (let i = 0; i < ids.length; i++) suppressedKeys.delete(ids[i]!);
  found.onRelease?.();
};

/**
 * Drop auto-repeat key-downs for `keyOrEvent` until the key is released.
 *
 * Suppression is lifted by the key's key-up, or by the next fresh (non-repeat)
 * key-down — the latter so platforms that swallow key-up (webOS) can't wedge a
 * key permanently. Non-repeat key-downs are never suppressed. `onRelease` runs
 * when suppression lifts, whichever way it lifts, and is delivered regardless of
 * where focus has moved in the meantime.
 *
 * Pass the `KeyboardEvent` where you have one: the key is then matched on both
 * its name and its keyCode, which is what lets a key-up reporting a different
 * `key` for the same physical key (webOS Back) still lift the suppression.
 *
 * `useHold` calls this itself when a hold fires; call it directly only when
 * implementing hold behavior outside that primitive.
 */
export const suppressKeyUntilRelease = (
  keyOrEvent: KeyboardEvent | KeyNameOrKeyCode,
  onRelease?: () => void,
): void => {
  const ids = keyIdentities(keyOrEvent);
  if (ids.length === 0) return;
  const suppression: Suppression = { ids, onRelease };
  for (const id of ids) suppressedKeys.set(id, suppression);
};

/**
 * Lift suppression added by {@link suppressKeyUntilRelease} early, running its
 * release callback.
 */
export const releaseKeySuppression = (
  keyOrEvent: KeyboardEvent | KeyNameOrKeyCode,
): void => {
  liftSuppression(
    typeof keyOrEvent !== "object"
      ? suppressedKeys.get(keyOrEvent)
      : findSuppression(keyNameId(keyOrEvent), keyCodeId(keyOrEvent)),
  );
};

// What each held key's key-down mapped to, under each of its identities.
const downMappings: Partial<Record<KeyNameOrKeyCode, string>> =
  Object.create(null);

// Returns whether the app consumed the event: a handler took it, or the focus
// manager dropped it on purpose (a suppressed repeat, a throttled press).
const handleKeyEvents = (
  keyMapEntries: KeyMapEntries,
  keydown?: KeyboardEvent,
  keyup?: KeyboardEvent,
): boolean => {
  if (keydown) {
    const name = keyNameId(keydown);
    const code = keyCodeId(keydown);
    const repeat = Config.inferKeyRepeat
      ? inferRepeat(keydown, name, code, Config.inferKeyRepeat)
      : keydown.repeat;
    if (repeat) {
      if (findSuppression(name, code)) return true;
    } else {
      // A fresh press starts a new gesture, so the previous one is over even
      // though its key-up never arrived. Settle it before handling this press.
      liftSuppression(findSuppression(name, code));
    }

    const mapped = keyMapEntries[keydown.key] || keyMapEntries[keydown.keyCode];
    if (mapped) {
      if (name !== undefined) downMappings[name] = mapped;
      if (code !== undefined) downMappings[code] = mapped;
    }
    return propagateKeyPress(keydown, mapped);
  }
  if (keyup) {
    // The key is up: whatever was suppressing its repeats is done. Settle it
    // before propagating, so a suppressor that is still in the focus path sees
    // its own release callback rather than a second one via the key-up below.
    const name = keyNameId(keyup);
    const code = keyCodeId(keyup);
    releaseHeldKey(name, code);
    liftSuppression(findSuppression(name, code));

    // webOS names Back `GoBack` going down and `Unidentified` coming up, so a
    // map that lists only the name would lose the release without this.
    const mapped =
      keyMapEntries[keyup.key] ||
      keyMapEntries[keyup.keyCode] ||
      (name !== undefined ? downMappings[name] : undefined) ||
      (code !== undefined ? downMappings[code] : undefined);
    if (name !== undefined) delete downMappings[name];
    if (code !== undefined) delete downMappings[code];
    return propagateKeyPress(keyup, mapped, true);
  }
  return false;
};

/**
 * What the focus manager reads off a key event. A browser's `KeyboardEvent`
 * has these; a host without a DOM raises objects that carry at least them,
 * and key handlers receive whichever object the host raised.
 */
export interface KeyEventLike {
  readonly key: string;
  readonly keyCode: number;
  readonly repeat: boolean;
  /**
   * Called on an event the app consumed when
   * `Config.preventDefaultOnHandledKeys` is set; optional, since a host's
   * own event objects need not have it.
   */
  preventDefault?(): void;
}

/**
 * Where {@link useFocusManager} listens for `keydown` and `keyup`: `document`
 * in a browser, or anything with the same two methods on a host without one,
 * such as a native key bridge.
 */
export interface KeyEventTarget {
  addEventListener(
    type: "keydown" | "keyup",
    listener: (event: KeyEventLike) => void,
  ): void;
  removeEventListener(
    type: "keydown" | "keyup",
    listener: (event: KeyEventLike) => void,
  ): void;
}

// Hand the event and its binding's map to reusable untracked callbacks.
// Taking both on entry keeps a re-entrant event from disturbing this dispatch.
let _dispatchEvent: KeyEventLike | undefined;
let _dispatchKeyMap: KeyMapEntries | undefined;

// Native hosts supply their own objects; handlers still use KeyboardEvent types.
const dispatchKeyDown = (): void => {
  const event = _dispatchEvent!;
  const keyMap = _dispatchKeyMap!;
  _dispatchEvent = _dispatchKeyMap = undefined;
  if (
    handleKeyEvents(keyMap, event as KeyboardEvent) &&
    Config.preventDefaultOnHandledKeys
  ) {
    event.preventDefault?.();
  }
};

const dispatchKeyUp = (): void => {
  const event = _dispatchEvent!;
  const keyMap = _dispatchKeyMap!;
  _dispatchEvent = _dispatchKeyMap = undefined;
  if (
    handleKeyEvents(keyMap, undefined, event as KeyboardEvent) &&
    Config.preventDefaultOnHandledKeys
  ) {
    event.preventDefault?.();
  }
};

/**
 * Bind key listeners, with automatic cleanup when called in a Svelte component.
 * A host calling this outside component initialization owns the returned disposer.
 */
export const useFocusManager = (
  userKeyMap?: Partial<KeyMap>,
  target?: KeyEventTarget,
): (() => void) => {
  // Ignore the old second-argument options object, as before.
  const eventTarget =
    target != null &&
    isFunction(target.addEventListener) &&
    isFunction(target.removeEventListener)
      ? target
      : typeof document !== "undefined"
        ? document
        : undefined;
  if (eventTarget === undefined) return () => {};

  let keyMapEntries = defaultKeyMapEntries;
  const keyPressHandler = (event: KeyEventLike) => {
    _dispatchEvent = event;
    _dispatchKeyMap = keyMapEntries;
    untrack(dispatchKeyDown);
  };
  const keyUpHandler = (event: KeyEventLike) => {
    _dispatchEvent = event;
    _dispatchKeyMap = keyMapEntries;
    untrack(dispatchKeyUp);
  };

  let disposed = false;
  let listening = false;
  const listen = () => {
    if (disposed) return;
    if (userKeyMap) keyMapEntries = flattenKeyMap(userKeyMap);
    eventTarget.addEventListener("keydown", keyPressHandler);
    eventTarget.addEventListener("keyup", keyUpHandler);
    listening = true;
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (!listening) return;
    eventTarget.removeEventListener("keydown", keyPressHandler);
    eventTarget.removeEventListener("keyup", keyUpHandler);
    suppressedKeys.clear();
    heldKeys.clear();
  };

  // Unlike onMount, this checks for a component context on the server too.
  // Delay component-owned listeners so neither SSR nor a skipped mount binds them.
  try {
    getAllContexts();
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !error.message.includes("lifecycle_outside_component")
    ) {
      throw error;
    }
    listen();
    return dispose;
  }

  onMount(() => {
    listen();
    return dispose;
  });
  return dispose;
};
