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

function update<T>(value: T | ((previous: T) => T), previous: T): T {
  return typeof value === "function" ? (value as (previous: T) => T)(previous) : value;
}

export function createInfiniteItems<T>(fetcher: (page: number) => Promise<T[]>): [() => T[], InfiniteItems<T>] {
  let items = $state.raw<T[]>([]);
  let page = $state(0);
  let end = $state(false);

  $effect(() => {
    const requestedPage = page;
    let cancelled = false;
    void Promise.resolve().then(() => fetcher(requestedPage)).then((content) => {
      if (cancelled) return;
      if (!content.length) end = true;
      items = [...items, ...content];
    }, (error: unknown) => {
      if (!cancelled) throw error;
    });
    return () => { cancelled = true; };
  });

  return [() => items, {
    page: () => page,
    setPage: (value) => page = update(value, page),
    setItems: (value) => items = update(value, items),
    end: () => end,
    setEnd: (value) => end = update(value, end),
  }];
}
