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
