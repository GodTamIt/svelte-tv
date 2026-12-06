<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import type { ElementNode } from "../../src/core/elementNode.js";
  import type { KeyHandler } from "../../src/core/focusKeyTypes.js";
  import { consume } from "./handlers.js";

  let { onEnter, loaded, ref }: { onEnter: KeyHandler; loaded: () => void; ref: (node: ElementNode) => void } = $props();
</script>

<view {ref} {onEnter} onLeft={consume} onEvent={{ loaded }} />
