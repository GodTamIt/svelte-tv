<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Text } from "svelte-tv-native";
  import type { RouteProps } from "svelte-tv-native/primitives/router";

  let { location }: RouteProps = $props();
</script>

<Text y={400} text={location.pathname} />
