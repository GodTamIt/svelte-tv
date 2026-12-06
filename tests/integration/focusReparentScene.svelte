<!-- SPDX-License-Identifier: BSD-2-Clause -->

<script lang="ts">
  import { View } from "sveltetv";
  import { Portal } from "sveltetv/primitives";

  let { display }: { display: "block" | "flex" } = $props();
  let destination = $state("before");

  export function move() { destination = "after"; }
</script>

<View id="shared">
  <View id="before" style={{ display }} />
  <View id="after" style={{ display }} />
  <Portal mount={destination}>
    <View id="branch">
      <View id="leaf" autofocus />
    </View>
  </Portal>
</View>
