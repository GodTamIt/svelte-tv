<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { View } from 'svelte-tv';
  import { KeepAlive } from 'svelte-tv/primitives/router';
  import PortalContent, { setContent } from './PortalContent.svelte';

  let { dispose }: { dispose: () => void } = $props();
  let open = $state(true);
  setContent(() => 200);

  export function show(value: boolean) { open = value; }
</script>

{#if open}
  <View id="cache-origin">
    <KeepAlive id="standalone">
      <PortalContent {dispose} />
    </KeepAlive>
  </View>
{/if}
