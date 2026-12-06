<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { untrack } from "svelte";
  import { useFocusManager, type KeyEventTarget } from "svelte-tv";
  import { MemoryRouter, type RouteDefinition, type Router } from "svelte-tv/primitives/router";

  let { keys, router, routes }: { keys: KeyEventTarget; router: Router; routes: RouteDefinition[] } = $props();
  useFocusManager(undefined, untrack(() => keys));
</script>

<MemoryRouter {router} {routes} />
