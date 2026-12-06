<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import type { RouteProps } from "../../src/primitives/routerState.js";
  let { params, location, isAlive }: RouteProps = $props();
  let id = $derived(params.id ?? location.pathname);
</script>

<view {id} hidden={!isAlive()} width={50} height={50}>
  <view id={`${id}:button`} width={20} height={20} />
</view>
