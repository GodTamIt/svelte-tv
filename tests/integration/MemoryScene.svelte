<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from "svelte";
  import { useFocusManager, type KeyEventTarget } from "svelte-tv-native";
  import { MemoryRouter, type RouteDefinition, type Router } from "svelte-tv-native/primitives/router";

  let { keys, router, routes }: { keys: KeyEventTarget; router: Router; routes: RouteDefinition[] } = $props();
  useFocusManager(undefined, untrack(() => keys));
</script>

<MemoryRouter {router} {routes} />
