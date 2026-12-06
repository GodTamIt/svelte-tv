<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import type { ElementNode } from "../core/elementNode.js";
  import KeepAlive from "./KeepAlive.svelte";
  import RouteSlot from "./RouteSlot.svelte";
  import type { RoutePresentation, RouteRecord } from "./routerState.js";

  let { records, read, cacheId, frame }: {
    records: readonly RouteRecord[];
    read: (key: string) => RoutePresentation | undefined;
    cacheId: (key: string) => string;
    frame: (key: string) => (node: ElementNode) => () => void;
  } = $props();
</script>

{#snippet page(entry: RoutePresentation)}
  {@const Page = entry.record.route.component}
  {#snippet outlet()}
    <RouteSlot records={entry.record.children} {read} {cacheId} {frame} />
  {/snippet}
  <Page location={entry.location} params={entry.params} isAlive={() => read(entry.record.key)?.active ?? false}
    children={entry.record.children.length ? outlet : undefined} />
{/snippet}

<!-- Each page renders straight in the branch that adds and removes it, so
     transitions on its own elements are local to that branch and play. -->
{#each records as record (record.key)}
  {@const entry = read(record.key)}
  {#if record.route.keepAlive && entry}
    <KeepAlive id={cacheId(record.key)} routeId={record.id} route active={entry.active}
      shouldDispose={record.route.shouldDispose && (() => record.route.shouldDispose!(record.id))}>
      {@render page(entry)}
    </KeepAlive>
  {:else if entry?.active}
    <view forwardFocus={0} {@attach frame(record.key)}>
      {@render page(entry)}
    </view>
  {/if}
{/each}
