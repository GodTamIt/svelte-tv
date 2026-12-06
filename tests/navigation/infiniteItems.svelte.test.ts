// SPDX-License-Identifier: BSD-2-Clause

import { flushSync } from "svelte";
import { expect, it } from "vitest";
import { createInfiniteItems, type InfiniteItems } from "../../src/navigation/createInfiniteItems.svelte.js";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

it("keeps every page requested before the previous one arrives, in page order", async () => {
  const resolvers = new Map<number, () => void>();
  let items!: () => number[];
  let api!: InfiniteItems<number>;
  const destroy = $effect.root(() => {
    [items, api] = createInfiniteItems((page) => new Promise<number[]>((resolve) => {
      resolvers.set(page, () => resolve([page * 10, page * 10 + 1]));
    }));
  });
  try {
    flushSync();
    await settle();
    api.setPage((page) => page + 1);
    flushSync();
    api.setPage((page) => page + 1);
    flushSync();
    await settle();

    resolvers.get(2)!();
    resolvers.get(0)!();
    await settle();
    expect(items()).toEqual([0, 1]);
    resolvers.get(1)!();
    await settle();
    expect(items()).toEqual([0, 1, 10, 11, 20, 21]);
  } finally {
    destroy();
  }
});

function pages() {
  const replies = new Map<number, { resolve: () => void; reject: () => void }>();
  let calls = 0;
  let items!: () => number[];
  let api!: InfiniteItems<number>;
  const destroy = $effect.root(() => {
    [items, api] = createInfiniteItems((page) => {
      calls++;
      return new Promise<number[]>((resolve, reject) => {
        replies.set(page, { resolve: () => resolve([page * 10]), reject: () => reject(new Error(`page ${page}`)) });
      });
    });
  });
  return { replies, items: () => items(), api: () => api, calls: () => calls, destroy };
}

it("retries a failed page before the next one, without ending the list", async () => {
  const failures: unknown[] = [];
  const report = (error: unknown) => { failures.push(error); };
  process.on("unhandledRejection", report);
  const list = pages();
  try {
    flushSync();
    await settle();
    list.replies.get(0)!.resolve();
    await settle();
    list.api().setPage(1);
    flushSync();
    await settle();
    list.replies.get(1)!.reject();
    await settle();
    expect(list.api().end()).toBe(false);
    expect(failures).toHaveLength(1);

    list.api().setPage(2);
    flushSync();
    await settle();
    list.replies.get(2)!.resolve();
    list.replies.get(1)!.resolve();
    await settle();
    expect(list.items()).toEqual([0, 10, 20]);
  } finally {
    process.off("unhandledRejection", report);
    list.destroy();
  }
});

it("drops pages still loading for a list that was reset", async () => {
  const list = pages();
  try {
    flushSync();
    await settle();
    const stale = list.replies.get(0)!;
    list.api().reset();
    flushSync();
    await settle();
    expect(list.calls()).toBe(2);
    stale.resolve();
    await settle();
    expect(list.items()).toEqual([]);
    list.replies.get(0)!.resolve();
    await settle();
    expect(list.items()).toEqual([0]);
  } finally {
    list.destroy();
  }
});
