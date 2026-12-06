<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { untrack } from "svelte";
  import { VirtualRow, View } from "svelte-tv";
  import type { RouteProps } from "svelte-tv/primitives/router";

  let { location }: RouteProps = $props();
  const path = untrack(() => location.pathname);
  const items = Array.from({ length: 100 }, (_, item) => item);
</script>

<VirtualRow id={`${path}:row`} autofocus each={items} displaySize={5} width={1920} height={200}>
  {#snippet children(item)}
    <View id={`${path}:item-${item}`} width={300} height={200} />
  {/snippet}
</VirtualRow>
