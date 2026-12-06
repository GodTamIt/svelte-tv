<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import View from "../View.svelte";
  import type { ViewProps } from "../elements.js";
  import type { ElementNode } from "../core/elementNode.js";
  import type { AnimationSettings, NewOmit } from "../core/intrinsicTypes.js";
  import { ALPHA_FULL, ALPHA_NONE } from "./fade.js";

  interface Props extends NewOmit<ViewProps, "transition"> {
    when?: boolean;
    transition?: AnimationSettings;
  }

  let { when, transition, children, onCreate, onDestroy, ...props }: Props = $props();
  let settings = $derived({ duration: 250, easing: "ease-in-out", ...transition });

  function enter(node: ElementNode) {
    if (node.lng.animate) {
      node.alpha = 0;
      node.animate(ALPHA_FULL, settings).start();
    }
    onCreate?.call(node, node);
  }

  async function exit(node: ElementNode) {
    await Promise.all([
      node.lng.animate && node.animate(ALPHA_NONE, settings).start().waitUntilStopped(),
      onDestroy?.call(node, node),
    ]);
  }
</script>

{#if when}
  <View {...props} onCreate={enter} onDestroy={exit} {children} />
{/if}
