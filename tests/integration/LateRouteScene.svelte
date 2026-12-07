<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import MemoryRouter from "../../src/primitives/MemoryRouter.svelte";
  import type { RouteDefinition, Router } from "../../src/primitives/routerState.js";

  let { router, routes }: { router: Router; routes: RouteDefinition[] } = $props();
</script>

<MemoryRouter {router} {routes} />
