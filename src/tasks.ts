// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import { Config, isDomRendererActive } from "./core/config.js";
import { activeElement } from "./core/activeElement.js";
import { toStore } from "svelte/store";

type Task = () => void;
interface Entry {
  callback: Task | undefined;
  prev?: Entry;
  next?: Entry;
}

let head: Entry | undefined;
let tail: Entry | undefined;
let enabled = false;
let timer: ReturnType<typeof setTimeout> | undefined;

function unlink(entry: Entry) {
  if (entry.prev) entry.prev.next = entry.next;
  else head = entry.next;
  if (entry.next) entry.next.prev = entry.prev;
  else tail = entry.prev;

  const callback = entry.callback;
  entry.prev = entry.next = entry.callback = undefined;
  return callback;
}

function stopTimer() {
  clearTimeout(timer);
  timer = undefined;
}

function cancelTask(entry: Entry) {
  if (!entry.callback) return;
  unlink(entry);
  if (!head) stopTimer();
}

function drain() {
  if (!enabled || !head || timer !== undefined) return;
  timer = setTimeout(() => {
    timer = undefined;
    if (enabled && head) {
      try { unlink(head)?.(); } finally { drain(); }
    }
  }, Config.taskDelay ?? 50);
}

export function setTasksEnabled(value: boolean) {
  enabled = value;
  drain();
}

export function clearTasks() {
  while (head) unlink(head);
  stopTimer();
}

export function scheduleTask(callback: Task, priority: "high" | "low" = "low") {
  const entry: Entry = { callback };
  if (priority === "high") {
    entry.next = head;
    if (head) head.prev = entry;
    else tail = entry;
    head = entry;
  } else {
    entry.prev = tail;
    if (tail) tail.next = entry;
    else head = entry;
    tail = entry;
  }
  drain();
  return cancelTask.bind(undefined, entry);
}

interface IdleSource {
  on(event: "idle", listener: Task): void;
  off(event: "idle", listener: Task): void;
}

// A looping animation, such as a marquee on the focused tile, keeps the
// renderer from ever going idle; background work resumes after this anyway.
const IDLE_FALLBACK_MS = 300;

/** Keep background work off the render thread while focus is moving. */
export function bindTasks(renderer: IdleSource) {
  let fallback: ReturnType<typeof setTimeout> | undefined;
  const idle = () => {
    clearTimeout(fallback);
    setTasksEnabled(true);
  };
  const unsubscribe = toStore(activeElement).subscribe(() => {
    setTasksEnabled(isDomRendererActive());
    clearTimeout(fallback);
    fallback = setTimeout(idle, IDLE_FALLBACK_MS);
  });
  renderer.on("idle", idle);
  return () => {
    clearTimeout(fallback);
    unsubscribe();
    renderer.off("idle", idle);
    setTasksEnabled(false);
    clearTasks();
  };
}
