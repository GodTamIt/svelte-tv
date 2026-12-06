// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import { Config, isDomRendererActive } from './core/config.js';
import { activeElement } from './core/activeElement.js';
import { toStore } from 'svelte/store';

type Task = () => void;
const queue: Task[] = [];
let enabled = false;
let timer: ReturnType<typeof setTimeout> | undefined;

function drain() {
  if (!enabled || !queue.length || timer !== undefined) return;
  timer = setTimeout(() => {
    timer = undefined;
    if (enabled) {
      try { queue.shift()?.(); } finally { drain(); }
    }
  }, Config.taskDelay ?? 50);
}

export function setTasksEnabled(value: boolean) {
  enabled = value;
  drain();
}

export function clearTasks() {
  queue.length = 0;
  clearTimeout(timer);
  timer = undefined;
}

export function scheduleTask(callback: Task, priority: 'high' | 'low' = 'low') {
  if (priority === 'high') queue.unshift(callback);
  else queue.push(callback);
  drain();
}

interface IdleSource {
  on(event: 'idle', listener: Task): void;
  off(event: 'idle', listener: Task): void;
}

/** Keep background work off the render thread while focus is moving. */
export function bindTasks(renderer: IdleSource) {
  const idle = () => setTasksEnabled(true);
  const unsubscribe = toStore(activeElement).subscribe(() => setTasksEnabled(isDomRendererActive()));
  renderer.on('idle', idle);
  return () => {
    unsubscribe();
    renderer.off('idle', idle);
    setTasksEnabled(false);
    clearTasks();
  };
}
