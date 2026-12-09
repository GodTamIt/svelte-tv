<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import Text from "../Text.svelte";
  import type { ElementNode } from "../core/elementNode.js";
  import type { OnEvent } from "../core/intrinsicTypes.js";
  import type { MarqueeTextProps } from "./marqueeTypes.js";

  /**
   * How long `marquee` holds before the full line is laid out and measured. Focus
   * passing along a row of titles then lays out nothing more than each title's
   * ellipsized line: a TV's CPU spent about 10 ms of every key press measuring the
   * focused card's titles (TCL Google TV, Cortex-A73 at 1.4 GHz).
   */
  const SETTLE = 250;

  let { clipWidth, marquee, speed = 200, delay = 1000, scrollGap, easing = "linear", children, text, onEvent, ...props }: MarqueeTextProps = $props();
  let label = $derived(text ?? (Array.isArray(children) ? children.join("") : children));
  let width = $state.raw(0);
  let armed = $state.raw(false);
  let first = $state.raw<ElementNode>();
  let second = $state.raw<ElementNode>();
  let scrolling = $derived(armed && clipWidth > 0 && width > clipWidth);
  /** When `marquee` last turned on: the first lap starts `delay` after it. */
  let since = 0;

  $effect(() => {
    if (!marquee || speed <= 0) {
      armed = false;
      width = 0;
      return;
    }
    since = Date.now();
    const timer = setTimeout(() => { armed = true; }, Math.min(delay, SETTLE));
    return () => clearTimeout(timer);
  });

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
    // Every lap waits `delay`, the first counted from when `marquee` turned on.
    const settings = {
      duration: distance / speed * 1000,
      delay: Math.max(0, delay - (Date.now() - since)),
      repeat: Infinity,
      repeatDelay: delay,
      easing,
    };
    first.x = 0;
    second.x = distance;
    const a = first.animate({ x: -distance }, settings).start();
    const b = second.animate({ x: 0 }, settings).start();
    return () => { a.stop(); b.stop(); };
  });
</script>

{#if armed}
  <Text {...props} text={label} bind:ref={first} width={undefined} maxWidth={undefined} contain={undefined} maxLines={1}
    alpha={scrolling ? props.alpha ?? 1 : 0.001} onEvent={events} />
{/if}
{#if scrolling}
  <Text {...props} text={label} bind:ref={second} width={undefined} maxWidth={undefined} contain={undefined} maxLines={1} />
{:else}
  <Text {...props} text={label} contain="width" maxWidth={clipWidth} maxLines={1} />
{/if}
