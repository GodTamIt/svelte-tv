// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import type { Component, ComponentProps } from "svelte";
import LazyImport from "./LazyImport.svelte";

const NATIVE_ESM_CHUNK = /dynamically imported module:?\s*(https?:\/\/\S+?\.js(?:\?\S*)?)/i;
export const RETRY_DELAYS = [500, 2000, 5000];

export function cacheBustableUrl(error: unknown): string | undefined {
  return NATIVE_ESM_CHUNK.exec(error instanceof Error ? error.message : String(error))?.[1];
}

export function cacheBust(url: string, retry = 1): string {
  const parsed = new URL(url);
  parsed.searchParams.set("chunkRetry", String(retry));
  return parsed.href;
}

let nativeImport: ((url: string) => Promise<unknown>) | null | undefined;

function importer() {
  // Keep import() out of the bundle's syntax for TV browsers that cannot parse it.
  if (nativeImport === undefined) {
    try { nativeImport = new Function("url", "return import(url)") as NonNullable<typeof nativeImport>; }
    catch { nativeImport = null; }
  }
  return nativeImport;
}

export function lazy<T extends Component<any>>(loader: () => Promise<{ default: T }>) {
  type Module = { default: T };
  let resolved: T | undefined;
  let pending: Promise<Module> | undefined;

  function attempt(index: number, url?: string): Promise<Module> {
    return Promise.resolve().then(() => {
      const load = index && url ? importer() : null;
      return load && url ? load(cacheBust(url, index)) as Promise<Module> : loader();
    }).catch((error: unknown) => {
      const delay = RETRY_DELAYS[index];
      if (delay === undefined) throw error;
      return new Promise<void>((resolve) => setTimeout(resolve, delay)).then(() =>
        attempt(index + 1, cacheBustableUrl(error) ?? url));
    });
  }

  function preload() {
    return pending ??= attempt(0).then((module) => {
      resolved = module.default;
      return module;
    }, (error: unknown) => {
      pending = undefined;
      throw error;
    });
  }

  const component: Component<ComponentProps<T>> = (anchor, props) =>
    LazyImport(anchor, { load: preload, props, resolved: () => resolved });
  return Object.assign(component, { preload });
}
