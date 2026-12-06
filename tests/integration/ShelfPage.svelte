<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script module lang="ts">
  const loaders: Record<string, () => void> = {};
  /** Delivers the shelves of the page at `path`, as a fetch would. */
  export function load(path: string) { loaders[path]?.(); }
  export const settings = { eager: true };
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { Column, Row, View } from "svelte-tv";
  import type { RouteProps } from "svelte-tv/primitives/router";

  let { location }: RouteProps = $props();
  const path = untrack(() => location.pathname);
  let rows = $state.raw<number[]>(settings.eager ? Array.from({ length: 8 }, (_, row) => row) : []);
  loaders[path] = () => { rows = Array.from({ length: 8 }, (_, row) => row); };
  const cards = Array.from({ length: 12 }, (_, card) => card);
</script>

<Column id={`${path}:shelves`} autofocus width={1920} height={1080} scroll="auto">
  {#each rows as row (row)}
    <Row id={`${path}:row-${row}`} width={1920} height={200} scroll="auto">
      {#each cards as card (card)}
        <View id={`${path}:card-${row}-${card}`} width={300} height={200} />
      {/each}
    </Row>
  {/each}
</Column>
