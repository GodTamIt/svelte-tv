<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import { onDestroy } from "svelte";
  import type { ElementNode } from "../core/elementNode.js";
  import View from "../View.svelte";
  import type { ViewProps } from "../elements.js";

  let { onRender, onRemove, ref, children, ...props }: ViewProps = $props();
  let node: ElementNode | undefined;

  onDestroy(() => {
    node?.destroy();
  });
</script>

<View
  {...props}
  preserve
  ref={(element: ElementNode) => { node = element; if (typeof ref === "function") ref(element); }}
  onRender={onRender ?? ((element: ElementNode) => { element.hidden = false; })}
  onRemove={onRemove ?? ((element: ElementNode) => { element.hidden = true; })}
  {children}
/>
