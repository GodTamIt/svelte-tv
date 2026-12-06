<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script module lang="ts">
  let nextOutlet = 0;
</script>

<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type { ElementNode } from "../core/elementNode.js";
  import RouteSlot from "./RouteSlot.svelte";
  import { removeKeepAliveRouteEntry } from "./keepAlive.js";
  import { rememberPage, restorePage } from "./pageMemory.js";
  import { resolveRouteBranch, routeRecords, useRouter, type RouteLocation, type RoutePresentation, type RouteRecord, type RouterProps } from "./routerState.js";

  let { routes = [], fallback }: Pick<RouterProps, "routes" | "fallback"> = $props();
  const router = useRouter();
  const outlet = nextOutlet++;
  let location = $derived(router.location());
  let records = $derived(routeRecords(routes));
  let match = $derived(resolveRouteBranch(records, location.pathname));
  let visited = $state.raw(new Map<string, RoutePresentation>());
  const cacheId = (key: string) => `${outlet}:${key}`;
  const read = (key: string) => visited.get(key);
  const placeId = (key: string, location: RouteLocation) => `${cacheId(key)}@${location.key}`;

  // Each page that isn't kept alive renders in a frame, which Back brings
  // to the place in it the viewer left.
  const frames = new Map<string, ElementNode>();
  const attachments = new Map<string, (node: ElementNode) => () => void>();
  function frame(key: string) {
    let attachment = attachments.get(key);
    if (!attachment) {
      attachments.set(key, attachment = (node) => {
        frames.set(key, node);
        const entry = untrack(() => read(key));
        const stop = entry ? restorePage(node, placeId(key, entry.location)) : undefined;
        return () => {
          stop?.();
          if (frames.get(key) === node) frames.delete(key);
        };
      });
    }
    return attachment;
  }

  function retain(records: RouteRecord[], next: Map<string, RoutePresentation>) {
    for (const record of records) {
      const previous = visited.get(record.key);
      if (previous && record.route.keepAlive) next.set(record.key, { ...previous, record, active: false });
      retain(record.children, next);
    }
  }

  $effect.pre(() => {
    const current = match;
    const next = location;
    const available = records;
    untrack(() => {
      for (const [key, previous] of visited) {
        const node = frames.get(key);
        if (node && previous.active && previous.location.key !== next.key) {
          rememberPage(node, placeId(key, previous.location));
        }
      }
      // Snapshots belong to the outlet, so cached children survive removal of an uncached layout.
      const retained = new Map<string, RoutePresentation>();
      retain(available, retained);
      if (current) {
        for (const record of current.branch) {
          retained.set(record.key, { record, location: next, params: current.params, active: true });
        }
      }
      for (const [key, previous] of visited) {
        if (previous.record.route.keepAlive && !retained.get(key)?.record.route.keepAlive) {
          removeKeepAliveRouteEntry(cacheId(key));
        }
      }
      visited = retained;
      if (current) {
        for (const record of current.branch) {
          if (!record.route.preload) continue;
          const warn = (error: unknown) => console.warn(`Route preload failed for "${record.id}":`, error);
          try {
            const result = record.route.preload({ location: next, params: current.params, isAlive: () => read(record.key)?.active ?? false });
            Promise.resolve(result).catch(warn);
          } catch (error) {
            warn(error);
          }
        }
      }
    });
  });

  onDestroy(() => { for (const key of visited.keys()) removeKeepAliveRouteEntry(cacheId(key)); });
</script>

<RouteSlot {records} {read} {cacheId} {frame} />
{#if !match}
  {@render fallback?.()}
{/if}
