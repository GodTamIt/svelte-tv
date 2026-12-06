<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import View from "../View.svelte";
  import { isDomRendererActive } from "../core/config.js";
  import type { ViewProps } from "../elements.js";
  import type { OnEvent } from "../core/intrinsicTypes.js";

  interface Props extends ViewProps {
    src: string;
    placeholder?: string;
    fallback?: string;
  }

  let { src, placeholder, fallback, color = 0xffffffff, onEvent, children, ...props }: Props = $props();
  let loaded = $state.raw<string>();
  let failed = $state.raw<string>();
  const dom = isDomRendererActive();

  $effect(() => {
    const requested = src;
    loaded = failed = undefined;
    if (!dom || !placeholder) return;
    const image = new window.Image();
    // As in the DOM backend: old WebKit (PS4 WebMAF) fails a data: URI requested with CORS.
    if (!requested.startsWith("data:")) image.crossOrigin = "anonymous";
    image.onload = () => { loaded = requested; };
    image.onerror = () => { failed = requested; };
    image.src = requested;
    return () => { image.onload = image.onerror = null; };
  });

  let display = $derived(failed === src ? fallback ?? placeholder : dom && placeholder && loaded !== src ? placeholder : src);
  const events: OnEvent = {
    loaded(node, event) {
      if (node.src === src) loaded = src;
      onEvent?.loaded?.(node, event);
    },
    failed(node, event) {
      if (node.src === src) failed = src;
      onEvent?.failed?.(node, event);
    },
    freed(node, event) { onEvent?.freed?.(node, event); },
    inViewport(node, event) { onEvent?.inViewport?.(node, event); },
    outOfViewport(node, event) { onEvent?.outOfViewport?.(node, event); },
  };
</script>

<View {...props} src={display} {color} onEvent={events}>
  {#if !dom && placeholder && loaded !== src && failed !== src}
    <view _sceneProps={{ src: placeholder, color, width: props.width, height: props.height, skipFocus: true }} />
  {/if}
  {@render children?.()}
</View>
