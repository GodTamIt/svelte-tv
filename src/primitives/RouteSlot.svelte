<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import KeepAlive from './KeepAlive.svelte';
  import RouteSlot from './RouteSlot.svelte';
  import type { RoutePresentation, RouteRecord } from './routerState.js';

  let { records, read, cacheId }: {
    records: readonly RouteRecord[];
    read: (key: string) => RoutePresentation | undefined;
    cacheId: (key: string) => string;
  } = $props();
</script>

{#snippet render(key: string)}
  {@const entry = read(key)}
  {#if entry}
    {@const Page = entry.record.route.component}
    {#snippet outlet()}
      <RouteSlot records={entry.record.children} {read} {cacheId} />
    {/snippet}
    <Page location={entry.location} params={entry.params} isAlive={() => read(key)?.active ?? false}
      children={entry.record.children.length ? outlet : undefined} />
  {/if}
{/snippet}

{#each records as record (record.key)}
  {@const entry = read(record.key)}
  {#if record.route.keepAlive && entry}
    <KeepAlive id={cacheId(record.key)} routeId={record.id} route active={entry.active}
      shouldDispose={record.route.shouldDispose && (() => record.route.shouldDispose!(record.id))}>
      {@render render(record.key)}
    </KeepAlive>
  {:else if entry?.active}
    {@render render(record.key)}
  {/if}
{/each}
