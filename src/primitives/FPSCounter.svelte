<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import View from '../View.svelte';
  import type { ViewProps } from '../elements.js';
  import { fpsMetrics } from './fps.js';

  let { style, ...props }: ViewProps = $props();
  const mb = (value = 0) => `${(value / 1024 / 1024).toFixed(2)} Mb`;
  let stats = $derived([
    ['FPS', $fpsMetrics.fps], ['AVG', $fpsMetrics.average], ['MIN', $fpsMetrics.min], ['MAX', $fpsMetrics.max],
    ['Critical memory', mb($fpsMetrics.memory?.criticalThreshold)], ['Target memory', mb($fpsMetrics.memory?.targetThreshold)],
    ['Renderable memory', mb($fpsMetrics.memory?.renderableMemUsed)], ['Used memory', mb($fpsMetrics.memory?.memUsed)],
    ['Textures in memory', $fpsMetrics.memory?.loadedTextures ?? 0], ['Textures on screen', $fpsMetrics.memory?.renderableTexturesLoaded ?? 0],
    ['Quads', $fpsMetrics.quads], ['Draws', $fpsMetrics.draws],
  ]);
</script>

<View {...props} skipFocus style={{ color: 0x000000ff, height: 216, width: 330, x: 1900, y: 6, mountX: 1, zIndex: 100, ...style }}>
  {#each stats as [label, value], i (label)}
    <text text={`${label}:`} fontSize={14} color={0xf6f6f6ff} x={10} y={i * 17 + 6} />
    <text text={String(value)} fontSize={14} color={0xf6f6f6ff} x={230} y={i * 17 + 6} />
  {/each}
</View>
