<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import View from '../../src/View.svelte';
  import { useLocation, type RouteProps } from '../../src/primitives/router.js';

  let { children, params }: RouteProps = $props();
  const location = useLocation();
</script>

<View id="layout" data={{ path: location().pathname, id: params.id }}>
  {@render children?.()}
</View>
