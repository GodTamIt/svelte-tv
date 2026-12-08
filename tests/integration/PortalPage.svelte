<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { View } from "svelte-tv-native";
  import { Portal } from "svelte-tv-native/primitives";
  import type { RouteProps } from "svelte-tv-native/primitives/router";

  let { location }: RouteProps = $props();
</script>

<View id={location.pathname} autofocus width={100} height={100} />
<Portal>
  <View id="overlay" width={300} height={300} />
</Portal>
