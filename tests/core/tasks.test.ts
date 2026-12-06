// SPDX-License-Identifier: BSD-2-Clause

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Config } from "../../src/core/config.js";
import { setActiveElement } from "../../src/core/activeElement.js";
import type { ElementNode } from "../../src/core/elementNode.js";
import { bindTasks, clearTasks, scheduleTask, setTasksEnabled } from "../../src/tasks.js";

const taskDelay = Config.taskDelay;
const delay = 10;

beforeEach(() => {
  vi.useFakeTimers();
  Config.taskDelay = delay;
});

afterEach(() => {
  setTasksEnabled(false);
  clearTasks();
  Config.taskDelay = taskDelay;
  vi.useRealTimers();
});

describe("task scheduler", () => {
  it("runs high priority LIFO and low priority FIFO one task per delay", () => {
    const calls: string[] = [];
    scheduleTask(() => calls.push("low 1"));
    scheduleTask(() => calls.push("high 1"), "high");
    scheduleTask(() => calls.push("low 2"));
    scheduleTask(() => calls.push("high 2"), "high");

    setTasksEnabled(true);
    vi.advanceTimersByTime(delay - 1);
    expect(calls).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(["high 2"]);
    vi.advanceTimersByTime(delay);
    expect(calls).toEqual(["high 2", "high 1"]);
    vi.advanceTimersByTime(delay);
    expect(calls).toEqual(["high 2", "high 1", "low 1"]);
    vi.advanceTimersByTime(delay);
    expect(calls).toEqual(["high 2", "high 1", "low 1", "low 2"]);
  });

  it("removes head middle and tail without stalling live work", () => {
    const cancelled = vi.fn();
    const first = vi.fn();
    const second = vi.fn();
    const cancelHead = scheduleTask(cancelled);
    scheduleTask(first);
    const cancelMiddle = scheduleTask(cancelled);
    scheduleTask(second);
    const cancelTail = scheduleTask(cancelled);

    setTasksEnabled(true);
    vi.advanceTimersByTime(delay - 1);
    cancelHead();
    cancelMiddle();
    cancelTail();
    cancelMiddle();
    vi.advanceTimersByTime(1);
    expect(first).toHaveBeenCalledOnce();
    expect(second).not.toHaveBeenCalled();
    vi.advanceTimersByTime(delay);
    expect(second).toHaveBeenCalledOnce();
    expect(cancelled).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels the timer when the last task is removed", () => {
    const cancelled = vi.fn();
    const live = vi.fn();
    setTasksEnabled(true);
    const cancel = scheduleTask(cancelled);
    vi.advanceTimersByTime(delay - 1);
    cancel();
    expect(vi.getTimerCount()).toBe(0);

    scheduleTask(live);
    cancel();
    vi.advanceTimersByTime(delay - 1);
    expect(live).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(live).toHaveBeenCalledOnce();
    expect(cancelled).not.toHaveBeenCalled();
  });

  it("clears pending work and invalidates its cancellation handles", () => {
    const cancelled = vi.fn();
    const live = vi.fn();
    setTasksEnabled(true);
    const cancelLow = scheduleTask(cancelled);
    const cancelHigh = scheduleTask(cancelled, "high");
    clearTasks();
    expect(vi.getTimerCount()).toBe(0);

    scheduleTask(live);
    cancelLow();
    cancelHigh();
    vi.advanceTimersByTime(delay);
    expect(live).toHaveBeenCalledOnce();
    expect(cancelled).not.toHaveBeenCalled();
  });

  it("schedules re-entrant work for the next delay", () => {
    const calls: string[] = [];
    const cancel = scheduleTask(() => {
      calls.push("first");
      scheduleTask(() => calls.push("high"), "high");
    });
    scheduleTask(() => calls.push("low"));
    setTasksEnabled(true);

    vi.advanceTimersByTime(delay);
    expect(calls).toEqual(["first"]);
    cancel();
    vi.advanceTimersByTime(delay);
    expect(calls).toEqual(["first", "high"]);
    vi.advanceTimersByTime(delay);
    expect(calls).toEqual(["first", "high", "low"]);
  });

  it("keeps the pending deadline if resumed before it fires", () => {
    const run = vi.fn();
    setTasksEnabled(true);
    scheduleTask(run);
    vi.advanceTimersByTime(delay - 1);
    setTasksEnabled(false);
    setTasksEnabled(true);
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledOnce();
  });

  it("waits a new delay if the pending deadline passed while paused", () => {
    const run = vi.fn();
    setTasksEnabled(true);
    scheduleTask(run);
    setTasksEnabled(false);
    vi.advanceTimersByTime(delay * 2);
    expect(run).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    setTasksEnabled(true);
    vi.advanceTimersByTime(delay - 1);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledOnce();
  });
});

it("resumes background work after focus moves under a renderer that never idles", () => {
  const renderer = { on: vi.fn(), off: vi.fn() };
  const unbind = bindTasks(renderer);
  const task = vi.fn();
  try {
    scheduleTask(task);
    setActiveElement({} as ElementNode);
    vi.advanceTimersByTime(1000);
    expect(task).toHaveBeenCalledOnce();
  } finally {
    unbind();
    setActiveElement(undefined);
  }
});
