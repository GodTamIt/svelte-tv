<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import type { ElementNode } from "./core/elementNode.js";
  import type { ViewProps } from "./elements.js";
  import { createScenePropsForwarder } from "./sceneProps.js";

  let { children, ref = $bindable(), ...props }: ViewProps = $props();
  const forward = createScenePropsForwarder();
  const forwarded = $derived(forward(props));
  let node: ElementNode | null = null;

  function setRef(value: ElementNode | null) {
    node = value;
    if (typeof ref !== "function") ref = value ?? undefined;
    else if (value) ref(value);
  }
</script>

<view _sceneProps={forwarded.scene} {...forwarded.attachments} bind:this={() => node, setRef}>
  {@render children?.()}
</view>
