<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import View from "../View.svelte";
  import type { ElementNode } from "../core/elementNode.js";
  import { openFocusScope } from "../core/focusManager.js";
  import type { ViewProps } from "../elements.js";
  import { useShown } from "./shown.js";

  interface Props extends ViewProps {
    onDismiss?: () => void;
    initialFocus?: () => ElementNode | undefined;
    fallbackFocus?: () => ElementNode | undefined;
  }

  let { onDismiss, initialFocus, fallbackFocus, onRender, ref = $bindable(), ...props }: Props = $props();
  const shown = useShown();
  let root: ElementNode | undefined;
  let close: (() => void) | undefined;
  const options = {
    get onDismiss() { return onDismiss; },
    get initialFocus() { return initialFocus; },
    get fallbackFocus() { return fallbackFocus; },
  };

  function sync(visible: boolean) {
    if (visible && root) close ??= openFocusScope(root, options);
    else if (close) {
      close();
      close = undefined;
    }
  }

  function render(node: ElementNode) {
    root = node;
    untrack(() => sync(shown()));
    onRender?.call(node, node);
  }

  $effect.pre(() => {
    const visible = shown();
    untrack(() => sync(visible));
  });
  onDestroy(() => sync(false));
</script>

<View {...props} bind:ref onRender={render} />
