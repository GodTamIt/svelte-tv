<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import View from "../View.svelte";
  import type { ElementNode } from "../core/elementNode.js";
  import type { MarqueeProps } from "./marqueeTypes.js";
  import MarqueeText from "./MarqueeText.svelte";

  let { marquee, textProps, children, delay, speed, scrollGap, easing, onLayout, ...props }: MarqueeProps = $props();
  let measuredWidth = $state.raw(0);
  let width = $derived(props.width ?? measuredWidth);
  let height = $derived(props.height ?? textProps?.lineHeight ?? (textProps?.fontSize ?? 16) * 1.5);

  function layout(node: ElementNode) {
    measuredWidth = node.width;
    onLayout?.call(node, node);
  }
</script>

<View {...props} {height} onLayout={layout} clipping>
  <MarqueeText {...textProps} {marquee} clipWidth={width} {delay} {speed} {scrollGap} {easing} {children} />
</View>
