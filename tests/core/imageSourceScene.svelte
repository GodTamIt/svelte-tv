<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import View from '../../src/View.svelte';

  let src = $state.raw<string | undefined>('first.png');

  export function update(next?: string) {
    src = next;
  }
</script>

<view id="native-group">
  <view id="native" {src} width={100} height={100} />
</view>
<View
  id="forwarded"
  {...(src === undefined ? {} : { src })}
  width={100}
  height={100}
  color={0xff0000ff}
/>
