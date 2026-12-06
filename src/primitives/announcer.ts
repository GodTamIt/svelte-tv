// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import { toStore } from "svelte/store";
import type { ElementNode } from "../core/elementNode.js";
import { focusPath } from "../core/focusManager.js";
import speakSeries, { type SeriesResult, type SpeechType } from "./speech.js";

export type { SeriesResult, SpeechType } from "./speech.js";
export { default as SpeechEngine } from "./speech.js";

declare module "../core/elementNode.js" {
  interface ElementNode {
    announce?: SpeechType;
    announceContext?: SpeechType;
    title?: SpeechType;
    loading?: boolean;
  }
}

interface TimerOptions {
  focusDebounce?: number;
  focusChangeTimeout?: number;
}

function debounce<T>(callback: (value: T) => void, delay: number) {
  let handle: ReturnType<typeof setTimeout> | undefined;
  let latest: T;
  function clear() {
    clearTimeout(handle);
    handle = undefined;
  }
  function flush() {
    if (handle === undefined) return;
    clear();
    callback(latest);
  }
  return Object.assign((value: T) => {
    latest = value;
    clear();
    handle = setTimeout(flush, delay);
  }, { clear, flush });
}

let previous: ElementNode[] = [];
let speaking: SeriesResult | undefined;
let notification: SeriesResult | undefined;
let reset = debounce(() => { previous = []; }, 300000);
let stop: (() => void) | undefined;

function announceFocus(path: ElementNode[]) {
  if (!Announcer.enabled || path.some((node) => node.loading)) return;
  reset(undefined);
  const changed = path.filter((node) => !previous.includes(node));
  previous = path.slice();
  const titles = changed.slice().reverse().map((node) => node.announce ?? node.title);
  const context = changed.map((node) => node.announceContext);
  const phrases = [...titles, ...context].filter((value): value is SpeechType => !!value);
  if (Announcer.debug) console.table(phrases);
  if (phrases.length) Announcer.speak(phrases);
}

export const Announcer = {
  debug: false,
  enabled: true,
  lang: "en-US",
  aria: false,
  voice: undefined as string | undefined,
  onFocusChange: debounce(announceFocus, 400),
  cancel() {
    speaking?.cancel();
  },
  clearPrevFocus(depth = 0) {
    previous = previous.slice(0, depth);
    reset(undefined);
  },
  speak(text: SpeechType, { append = false, notification: notify = false } = {}): SeriesResult | undefined {
    if (!Announcer.enabled || notification?.active) return speaking;
    if (append && speaking?.active) speaking.append(text);
    else speaking = speakSeries(text, Announcer.aria, Announcer.lang, Announcer.voice);
    if (notify) {
      const result = notification = speaking;
      void result.series.then(() => {
        if (notification !== result) return;
        notification = undefined;
        Announcer.refresh();
      });
    }
    return speaking;
  },
  refresh(depth = 0) {
    Announcer.clearPrevFocus(depth);
    Announcer.onFocusChange(focusPath());
  },
  setupTimers({ focusDebounce = 400, focusChangeTimeout = 300000 }: TimerOptions = {}) {
    Announcer.onFocusChange.clear();
    reset.clear();
    Announcer.onFocusChange = debounce(announceFocus, focusDebounce);
    reset = debounce(() => { previous = []; }, focusChangeTimeout);
  },
};

export function useAnnouncer(options?: TimerOptions) {
  if (!stop) {
    Announcer.setupTimers(options);
    let initial = true;
    stop = toStore(focusPath).subscribe((path) => {
      if (!initial) Announcer.onFocusChange(path);
      initial = false;
    });
  }
  return Announcer;
}

export function stopAnnouncer() {
  stop?.();
  stop = undefined;
  Announcer.onFocusChange.clear();
  reset.clear();
  previous = [];
  notification = undefined;
  Announcer.cancel();
}
