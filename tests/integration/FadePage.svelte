<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from "svelte";
  import { View } from "svelte-tv-native";
  import type { RouteProps } from "svelte-tv-native/primitives/router";
  import { fade, fly } from "svelte-tv-native/transition";

  let { location }: RouteProps = $props();
  const path = untrack(() => location.pathname);
</script>

<view id={path} in:fly={{ x: 100, duration: 100 }} out:fade={{ duration: 100 }}>
  <View id={`${path}:first`} autofocus />
</view>
