<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->

<script lang="ts">
  import View from "../View.svelte";
  import type { ColumnProps } from "./types.js";
  import { columnStyles, scrollToIndexWith } from "./utils/axis.js";
  import { chainFunctions } from "./utils/chainFunctions.js";
  import { defaultTransitionDown, defaultTransitionUp, handleNavigation, navigableForwardFocus } from "./utils/handleNavigation.js";
  import { scrollColumn } from "./utils/withScrolling.js";

  let { style, selected = 0, scroll, onUp, onDown, onLayout, onSelectedChanged, children, ...props }: ColumnProps = $props();
  const up = handleNavigation("up");
  const down = handleNavigation("down");
  const scrollToIndex = scrollToIndexWith(scrollColumn);
</script>

<View
  transitionUp={defaultTransitionUp}
  transitionDown={defaultTransitionDown}
  {...props}
  {selected}
  {scroll}
  {children}
  onUp={chainFunctions(onUp, up)}
  onDown={chainFunctions(onDown, down)}
  forwardFocus={navigableForwardFocus}
  {scrollToIndex}
  onLayout={selected ? chainFunctions(onLayout, scrollColumn) : onLayout}
  onSelectedChanged={chainFunctions(onSelectedChanged, scroll !== "none" && scrollColumn)}
  style={{ ...columnStyles, ...style }}
/>
