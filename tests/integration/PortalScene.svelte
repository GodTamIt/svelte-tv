<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { View } from "svelte-tv-native";
  import { Portal } from "svelte-tv-native/primitives";
  import PortalContent, { setContent } from "./PortalContent.svelte";

  let { dispose }: { dispose: () => void } = $props();
  let mount = $state("overlay-a");
  let width = $state(200);
  let open = $state(true);
  setContent(() => width);

  export function resize() { width = 320; }
  export function move(target: string) { mount = target; }
  export function close() { open = false; }
</script>

<View id="overlay-a" />
<View id="overlay-b" />
<View id="origin">
  {#if open}
    <Portal {mount}>
      <PortalContent {dispose} />
    </Portal>
  {/if}
</View>
