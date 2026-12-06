<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import Text from '../Text.svelte';
  import type { ElementNode } from '../core/elementNode.js';
  import type { OnEvent } from '../core/intrinsicTypes.js';
  import type { MarqueeTextProps } from './marqueeTypes.js';

  let { clipWidth, marquee, speed = 200, delay = 1000, scrollGap, easing = 'linear', children, text, onEvent, ...props }: MarqueeTextProps = $props();
  let label = $derived(text ?? (Array.isArray(children) ? children.join('') : children));
  let width = $state.raw(0);
  let first = $state.raw<ElementNode>();
  let second = $state.raw<ElementNode>();
  let scrolling = $derived(marquee && clipWidth > 0 && width > clipWidth && speed > 0);

  const events: OnEvent = {
    loaded(node, event) {
      width = event?.dimensions.w ?? node.width;
      onEvent?.loaded?.(node, event);
    },
    failed(node, event) { onEvent?.failed?.(node, event); },
    freed(node, event) { onEvent?.freed?.(node, event); },
    inViewport(node, event) { onEvent?.inViewport?.(node, event); },
    outOfViewport(node, event) { onEvent?.outOfViewport?.(node, event); },
  };

  $effect(() => {
    if (!scrolling || !first?.lng.animate || !second?.lng.animate) return;
    const distance = width + (scrollGap ?? clipWidth / 2);
    const settings = { duration: distance / speed * 1000, delay, easing, loop: true };
    first.x = 0;
    second.x = distance;
    const a = first.animate({ x: -distance }, settings).start();
    const b = second.animate({ x: 0 }, settings).start();
    return () => { a.stop(); b.stop(); };
  });
</script>

<Text {...props} text={label} bind:ref={first} width={undefined} maxWidth={undefined} contain={undefined} maxLines={1}
  alpha={scrolling ? props.alpha ?? 1 : 0.001} onEvent={events} />
{#if scrolling}
  <Text {...props} text={label} bind:ref={second} width={undefined} maxWidth={undefined} contain={undefined} maxLines={1} />
{:else}
  <Text {...props} text={label} contain="width" maxWidth={clipWidth} maxLines={1} />
{/if}
