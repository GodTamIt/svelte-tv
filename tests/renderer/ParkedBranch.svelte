<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  let open = $state(true);
  let pinned = $state(false);

  export function close() { open = false; }
  export function pin() { pinned = true; }
</script>

<view id="row" display="flex" w={100} h={10} forwardFocus={0}>
  {#if pinned || open}
    <view id="branch" w={20} h={10} color={0xffffffff}>
      <view id="leaf" autofocus />
    </view>
  {/if}
  <view id="tail" w={10} h={10} />
</view>
