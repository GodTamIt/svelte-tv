<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { ElementNode } from "./core/elementNode.js";
  import type { TextComponentProps } from "./elements.js";
  import { SceneProps } from "./sceneProps.svelte.js";

  let { children, ref = $bindable(), ...props }: TextComponentProps = $props();
  // The rest-props object stays the same; its values are read in `sync()`.
  // svelte-ignore state_referenced_locally
  const scene = new SceneProps(props);
  $effect.pre(() => scene.sync());
  const attachments = $derived(scene.attachments());
  let node: ElementNode | null = null;

  function setRef(value: ElementNode | null) {
    node = value;
    if (typeof ref !== "function") ref = value ?? undefined;
    else if (value) ref(value);
  }
</script>

<text _sceneProps={scene} {...attachments} bind:this={() => node, setRef}>
  {#if typeof children === "function"}
    {@render children()}
  {:else if children !== undefined}
    {Array.isArray(children) ? children.join("") : children}
  {/if}
</text>
