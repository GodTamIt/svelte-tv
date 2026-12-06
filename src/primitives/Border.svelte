<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import View from "../View.svelte";
  import type { ElementNode } from "../core/elementNode.js";
  import { BorderBoxStyle, type BorderProps } from "./borderBox.js";

  let { borderSpace = 6, width, height, style, children, onCreate, ...props }: BorderProps = $props();

  function size(node: ElementNode) {
    if (width === undefined && node.parent) node.width = node.parent.width + borderSpace * 2;
    if (height === undefined && node.parent) node.height = node.parent.height + borderSpace * 2;
    node.alpha = 1;
    onCreate?.call(node, node);
  }
</script>

<View x={-borderSpace} y={-borderSpace} skipFocus {width} {height} {...props}
  style={{ ...BorderBoxStyle, ...style }} onCreate={size} {children} />
