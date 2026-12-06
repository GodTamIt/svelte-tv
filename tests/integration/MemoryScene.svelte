<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { untrack } from "svelte";
  import { useFocusManager, type KeyEventTarget } from "sveltetv";
  import { MemoryRouter, type RouteDefinition, type Router } from "sveltetv/primitives/router";

  let { keys, router, routes }: { keys: KeyEventTarget; router: Router; routes: RouteDefinition[] } = $props();
  useFocusManager(undefined, untrack(() => keys));
</script>

<MemoryRouter {router} {routes} />
