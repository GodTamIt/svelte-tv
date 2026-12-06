// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

type Setter<T> = (value: T | ((previous: T) => T)) => T;

export interface InfiniteItems<T> {
  page: () => number;
  setPage: Setter<number>;
  setItems: Setter<T[]>;
  end: () => boolean;
  setEnd: Setter<boolean>;
}

interface Request<T> {
  done: boolean;
  content: readonly T[];
}

function update<T>(value: T | ((previous: T) => T), previous: T): T {
  return typeof value === "function" ? (value as (previous: T) => T)(previous) : value;
}

export function createInfiniteItems<T>(fetcher: (page: number) => Promise<T[]>): [() => T[], InfiniteItems<T>] {
  let items = $state.raw<T[]>([]);
  let page = $state(0);
  let end = $state(false);
  let disposed = false;
  // `onEndReached` fires on every press near the end, so a page can be asked
  // for before the last one arrives. Every request finishes, and results join
  // the list in the order the pages were requested.
  const pending: Request<T>[] = [];

  function settle() {
    while (pending[0]?.done) {
      const { content } = pending.shift()!;
      if (!content.length) end = true;
      else items = [...items, ...content];
    }
  }

  $effect(() => () => { disposed = true; });

  $effect(() => {
    const requestedPage = page;
    const request: Request<T> = { done: false, content: [] };
    pending.push(request);
    void Promise.resolve().then(() => fetcher(requestedPage)).then((content) => {
      if (disposed) return;
      request.done = true;
      request.content = content;
      settle();
    }, (error: unknown) => {
      if (disposed) return;
      request.done = true;
      settle();
      throw error;
    });
  });

  return [() => items, {
    page: () => page,
    setPage: (value) => page = update(value, page),
    setItems: (value) => items = update(value, items),
    end: () => end,
    setEnd: (value) => end = update(value, end),
  }];
}
