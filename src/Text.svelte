<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import type { ElementNode } from './core/elementNode.js';
  import type { TextComponentProps } from './elements.js';
  import { createScenePropsForwarder } from './sceneProps.js';

  let { children, ref = $bindable(), ...props }: TextComponentProps = $props();
  const forward = createScenePropsForwarder();
  const forwarded = $derived(forward(props));
  let node: ElementNode | null = null;

  function setRef(value: ElementNode | null) {
    node = value;
    if (typeof ref !== 'function') ref = value ?? undefined;
    else if (value) ref(value);
  }
</script>

<text _sceneProps={forwarded.scene} {...forwarded.attachments} bind:this={() => node, setRef}>
  {#if typeof children === 'function'}
    {@render children()}
  {:else if children !== undefined}
    {Array.isArray(children) ? children.join('') : children}
  {/if}
</text>
