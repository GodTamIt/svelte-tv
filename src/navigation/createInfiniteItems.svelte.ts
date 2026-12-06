// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

type Setter<T> = (value: T | ((previous: T) => T)) => T;

export interface InfiniteItems<T> {
  page: () => number;
  setPage: Setter<number>;
  setItems: Setter<T[]>;
  end: () => boolean;
  setEnd: Setter<boolean>;
  /** Empties the list and loads it again from page 0, ignoring pages still on their way. */
  reset: () => void;
}

interface Request<T> {
  page: number;
  done: boolean;
  failed: boolean;
  content: readonly T[];
}

function update<T>(value: T | ((previous: T) => T), previous: T): T {
  return typeof value === "function" ? (value as (previous: T) => T)(previous) : value;
}

export function createInfiniteItems<T>(fetcher: (page: number) => Promise<T[]>): [() => T[], InfiniteItems<T>] {
  let items = $state.raw<T[]>([]);
  let page = $state(0);
  let end = $state(false);
  let generation = $state(0);
  let disposed = false;
  // `onEndReached` fires on every press near the end, so a page can be asked
  // for before the last one arrives. Results join the list in the order the
  // pages were requested; a page that fails holds its place and is fetched
  // again before the next page is.
  let pending: Request<T>[] = [];

  function settle() {
    while (pending[0]?.done) {
      const { content } = pending.shift()!;
      if (!content.length) end = true;
      else items = [...items, ...content];
    }
  }

  function load(request: Request<T>) {
    const queue = pending;
    request.failed = false;
    void Promise.resolve().then(() => fetcher(request.page)).then((content) => {
      if (disposed || queue !== pending) return;
      request.done = true;
      request.content = content;
      settle();
    }, (error: unknown) => {
      if (disposed || queue !== pending) return;
      request.failed = true;
      throw error;
    });
  }

  $effect(() => () => { disposed = true; });

  $effect(() => {
    const requested = page;
    generation;
    for (const request of pending) if (request.failed) load(request);
    const request: Request<T> = { page: requested, done: false, failed: false, content: [] };
    pending.push(request);
    load(request);
  });

  return [() => items, {
    page: () => page,
    setPage: (value) => page = update(value, page),
    setItems: (value) => items = update(value, items),
    end: () => end,
    setEnd: (value) => end = update(value, end),
    reset() {
      pending = [];
      items = [];
      end = false;
      page = 0;
      generation++;
    },
  }];
}
