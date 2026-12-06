// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import { clamp, mod } from "./handleNavigation.js";

export interface VirtualWindow {
  start: number;
  selected: number;
  shiftBy: number;
  atStart: boolean;
  cursor: number;
  length: number;
}

export const emptyWindow: VirtualWindow = { start: 0, selected: 0, shiftBy: 0, atStart: true, cursor: 0, length: 0 };

export function virtualWindow(
  prev: VirtualWindow, c: number, delta: number, total: number,
  displaySize: number, buffer: number, scrollIndex: number, scroll: string, wrap: boolean,
): VirtualWindow {
  if (!total) return emptyWindow;

  if (
    total < displaySize ||
    (total === displaySize && (wrap || scroll !== "auto"))
  ) {
    const clamped = clamp(c, 0, total - 1);
    return { start: 0, selected: clamped, shiftBy: 0, atStart: c <= 0, cursor: clamped, length: total };
  }

  const length = displaySize + buffer;

  let windowLength = length;
  let start = prev.start;
  let selected = prev.selected;
  let atStart = prev.atStart;
  let shiftBy = -delta;

  switch (scroll) {
    case "always":
      if (wrap) {
        start = mod(c - 1, total);
        selected = 1;
      } else {
        start = clamp(
          c - buffer,
          0,
          Math.max(0, total - displaySize - buffer),
        );
        if (delta === 0 && c > 3) shiftBy = -2;
      }
      break;

    case "auto":
      if (wrap) {
        if (delta === 0) {
          selected = scrollIndex || 1;
          start = mod(c - (scrollIndex || 1), total);
        } else {
          start = mod(c - (prev.selected || 1), total);
        }
      } else {
        if (delta < 0) {
          if (prev.start > 0 && prev.selected >= displaySize) {
            start = prev.start;
            selected = prev.selected - 1;
          } else if (prev.start > 0) {
            start = prev.start - 1;
            selected = prev.selected;
          } else if (prev.start === 0 && !prev.atStart) {
            start = 0;
            selected = prev.selected - 1;
            atStart = true;
          } else if (selected >= displaySize - 1) {
            start = 0;
            selected = prev.selected - 1;
          } else {
            start = 0;
            selected = prev.selected - 1;
            shiftBy = 0;
          }
        } else if (delta > 0) {
          if (prev.selected < scrollIndex) {
            start = prev.start;
            selected = prev.selected + 1;
            shiftBy = 0;
          } else if (prev.selected === scrollIndex || atStart) {
            start = prev.start;
            selected = prev.selected + 1;
            atStart = false;
          } else if (prev.start === 0 && prev.selected === 0) {
            start = 0;
            selected = 1;
            atStart = false;
          } else if (prev.start >= total - displaySize) {
            start = prev.start;
            selected = c - start;
            shiftBy = 0;
          } else {
            start = prev.start + 1;
            selected = Math.max(prev.selected, scrollIndex + 1);
          }
        } else {
          if (c > 0) {
            start = Math.min(
              c - (scrollIndex || 1),
              total - displaySize,
            );
            selected = Math.max(scrollIndex || 1, c - start);
            shiftBy = total - c < 3 ? c - total : -1;
            atStart = false;
          } else {
            if (c !== prev.cursor) {
              start = c;
              if (c === 0) {
                atStart = true;
                selected = 0;
              }
            } else {
              start = prev.start;
              selected = prev.selected;
            }
          }
        }
      }
      break;

    case "edge": {
      const startScrolling = Math.max(
        1,
        displaySize + (atStart ? -1 : 0),
      );
      if (wrap) {
        if (delta > 0) {
          if (prev.selected < startScrolling) {
            selected = prev.selected + 1;
            shiftBy = 0;
          } else if (prev.selected === startScrolling && atStart) {
            selected = prev.selected + 1;
            atStart = false;
          } else {
            start = mod(prev.start + 1, total);
            selected = prev.selected;
          }
        } else if (delta < 0) {
          if (prev.selected > 1) {
            selected = prev.selected - 1;
            shiftBy = 0;
          } else {
            start = mod(prev.start - 1, total);
            selected = 1;
          }
        } else {
          start = mod(c - 1, total);
          selected = 1;
          shiftBy = -1;
          atStart = false;
        }
      } else {
        if (delta === 0) {
          selected = c > startScrolling ? startScrolling : c;
          start = c - selected;
          shiftBy = c > startScrolling ? -1 : 0;
          atStart = c < startScrolling;
        } else if (delta > 0) {
          if (prev.selected < startScrolling) {
            selected = prev.selected + 1;
            shiftBy = 0;
          } else if (prev.selected === startScrolling && atStart) {
            selected = prev.selected + 1;
            atStart = false;
          } else {
            start = prev.start + 1;
            selected = prev.selected;
            atStart = false;
          }
        } else if (delta < 0) {
          if (prev.selected > 1) {
            selected = prev.selected - 1;
            shiftBy = 0;
          } else if (c > 1) {
            start = Math.max(0, c - 1);
            selected = 1;
          } else if (c === 1) {
            start = 0;
            selected = 1;
          } else {
            start = 0;
            selected = 0;
            shiftBy = atStart ? 0 : shiftBy;
            atStart = true;
          }
        }
      }
      break;
    }
    case "none":
    default:

      start = prev.start;
      if (wrap) {

        windowLength = total < length ? total : length;
        const slot = mod(c - start, total);
        if (slot < 1 || slot >= windowLength) {
          start = mod(c - 1, total);
        } else if (slot > windowLength - 2) {
          start = mod(c + 2 - windowLength, total);
        }
        selected = mod(c - start, total);
      } else {
        if (c + 1 >= start + length) {
          start = c + 2 - length;
        } else if (c - 1 < start) {
          start = c - 1;
        }
        start = clamp(start, 0, Math.max(0, total - length));
        selected = c - start;
      }
      shiftBy = 0;
      break;
  }

  // The cursor must be mounted even on jumps and after data has shrunk.
  if (wrap) {
    if (mod(c - start, total) >= windowLength) start = mod(c - windowLength + 1, total);
    selected = mod(c - start, total);
  } else {
    start = clamp(start, Math.max(0, c - windowLength + 1), c);
    selected = c - start;
  }
  return { start, selected, shiftBy, atStart, cursor: c, length: Math.min(windowLength, wrap ? total : total - start) };
}
