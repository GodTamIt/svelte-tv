<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import MemoryRouter from "../../src/primitives/MemoryRouter.svelte";
  import type { RouteDefinition, Router } from "../../src/primitives/routerState.js";

  let { router, routes }: { router: Router; routes: RouteDefinition[] } = $props();
</script>

<MemoryRouter {router} {routes} />
