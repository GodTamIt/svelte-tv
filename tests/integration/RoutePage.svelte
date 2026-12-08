<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { Row, View } from "svelte-tv-native";
  import { useRouter, type RouteProps } from "svelte-tv-native/primitives/router";

  let { location, params, isAlive }: RouteProps = $props();
  const router = useRouter();
  const initialPath = untrack(() => location.pathname);
  const stop = router.beforeLeave(() => !blocked);
  let blocked = $state(false);
  let opened = $state(0);
  onDestroy(stop);
</script>

<Row id={initialPath} autofocus data={{ path: location.pathname, item: params.item, alive: isAlive(), opened }}>
  <View id={`${initialPath}/block`} onEnter={() => { blocked = true; return true; }} />
  <View id={`${initialPath}/open`} onEnter={() => { opened++; return true; }} />
</Row>
