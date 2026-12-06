<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script module lang="ts">
  let nextOutlet = 0;
</script>

<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import RouteSlot from './RouteSlot.svelte';
  import { removeKeepAliveRouteEntry } from './keepAlive.js';
  import { resolveRouteBranch, routeRecords, useRouter, type RoutePresentation, type RouteRecord, type RouterProps } from './routerState.js';

  let { routes = [], fallback }: Pick<RouterProps, 'routes' | 'fallback'> = $props();
  const router = useRouter();
  const outlet = nextOutlet++;
  let location = $derived(router.location());
  let records = $derived(routeRecords(routes));
  let match = $derived(resolveRouteBranch(records, location.pathname));
  let visited = $state.raw(new Map<string, RoutePresentation>());
  const cacheId = (key: string) => `${outlet}:${key}`;
  const read = (key: string) => visited.get(key);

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

<RouteSlot {records} {read} {cacheId} />
{#if !match}
  {@render fallback?.()}
{/if}
