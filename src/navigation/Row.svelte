<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->

<script lang="ts">
  import View from '../View.svelte';
  import type { RowProps } from './types.js';
  import { rowStyles, scrollToIndexWith } from './utils/axis.js';
  import { chainFunctions } from './utils/chainFunctions.js';
  import { defaultTransitionBack, defaultTransitionForward, handleNavigation, navigableForwardFocus } from './utils/handleNavigation.js';
  import { scrollRow } from './utils/withScrolling.js';

  let { style, selected = 0, scroll, onLeft, onRight, onLayout, onSelectedChanged, children, ...props }: RowProps = $props();
  const left = handleNavigation('left');
  const right = handleNavigation('right');
  const scrollToIndex = scrollToIndexWith(scrollRow);
</script>

<View
  transitionLeft={defaultTransitionBack}
  transitionRight={defaultTransitionForward}
  {...props}
  {selected}
  {scroll}
  {children}
  onLeft={chainFunctions(onLeft, left)}
  onRight={chainFunctions(onRight, right)}
  forwardFocus={navigableForwardFocus}
  {scrollToIndex}
  onLayout={selected ? chainFunctions(onLayout, scrollRow) : onLayout}
  onSelectedChanged={chainFunctions(onSelectedChanged, scroll !== 'none' && scrollRow)}
  style={{ ...rowStyles, ...style }}
/>
