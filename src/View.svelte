<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import type { ElementNode } from './core/elementNode.js';
  import type { ViewProps } from './elements.js';

  let { children, ref = $bindable(), ...props }: ViewProps = $props();
  let node: ElementNode | null = null;

  function setRef(value: ElementNode | null) {
    node = value;
    if (typeof ref !== 'function') ref = value ?? undefined;
    else if (value) ref(value);
  }
</script>

<view _sceneProps={{ ...props }} bind:this={() => node, setRef}>
  {@render children?.()}
</view>
