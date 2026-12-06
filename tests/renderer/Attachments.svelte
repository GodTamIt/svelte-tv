<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { createAttachmentKey } from "svelte/attachments";
  import View from "../../src/View.svelte";
  import Text from "../../src/Text.svelte";
  import type { ElementNode } from "../../src/core/elementNode.js";

  let { record }: { record: (phase: string, node: ElementNode) => void } = $props();

  function attachment(name: string) {
    return (node: ElementNode) => {
      record(`+${name}`, node);
      return () => record(`-${name}`, node);
    };
  }

  const key = createAttachmentKey();
  const directFirst = attachment("direct first");
  const spreadFirst = attachment("spread first");
  const directNext = attachment("direct next");
  const spreadNext = attachment("spread next");
  let direct = $state.raw<typeof directFirst | undefined>(directFirst);
  let spread = $state.raw<{ [key: symbol]: typeof spreadFirst | undefined }>({ [key]: spreadFirst });

  export function replace() {
    direct = directNext;
    spread = { [key]: spreadNext };
  }

  export function clear(dropKey = false) {
    direct = undefined;
    spread = dropKey ? {} : { [key]: undefined };
  }
</script>

<View id="view" style={{ width: 120 }} onEnter={() => true} {...spread} {@attach direct} />
<Text id="text" {...spread} {@attach direct}>caption</Text>
